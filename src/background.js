'use strict';

// Always sent. "SG_SS" is the short-lived result of a script on the search page, searches need an
// additional redirect without it.
const REQUIRED_COOKIES = ['SG_SS'];

function start() {
	let enabled = true;
	let whitelist = [];
	let searchCookies = new SearchCookies();
	let savedAnswers = new SavedAnswers();
	let ready = false;
	let loadedTabs = new Set(); // Tabs that have sent a request since the add-on was started
	let leftTabs = new Map(); // Tabs with an outdated search page, see leaveSearches()
	let anonymousTabs = new Set(); // Tabs that were loaded before the add-on has been turned off
	let filtered = new Map(); // Requests that have been sent without the account cookies: ID => time
	let deleted = 0; // Last time that all data was deleted

	// Changes are applied one after another
	let applying = Promise.resolve();
	let applySettings = () => {
		applying = applying.then(() => new Promise((resolve) => getSettings((settings) => {
			let apply = () => {
				enabled = settings.enabled;
				chrome.browserAction.setBadgeText({
					text: enabled ? '' : chrome.i18n.getMessage('badgeDisabled'),
				});
				whitelist = getWhitelist(settings);
				if(!settings.failed) {
					searchCookies.setPersistent(settings.get('allowNid').value == 1);
				}
				resolve();
				chrome.tabs.query({}, (tabs) => tabs.forEach(watchTab));
			};
			if(!ready || enabled == settings.enabled) {
				apply();
			} else if(settings.enabled) {
				// Go on without the account
				let isOutdated = (tab) => !tab.discarded && !anonymousTabs.has(tab.id);
				leaveSearches(isOutdated, (tab) => chrome.tabs.reload(tab.id), apply);
			} else {
				chrome.tabs.query({active: true, lastFocusedWindow: true}, (activeTabs) => {
					// Only repeat the current search with the account, the other tabs stay anonymous
					let isActive = (tab) => activeTabs.some((activeTab) => activeTab.id == tab.id);
					leaveSearches((tab) => !tab.discarded, (tab) => {
						if(isActive(tab)) {
							chrome.tabs.reload(tab.id);
						} else {
							leftTabs.delete(tab.id);
							anonymousTabs.add(tab.id);
						}
					}, apply);
				});
			}
		})));
		return applying;
	};
	let loaded = new Promise((resolve) => {
		searchCookies.load(() => savedAnswers.load(resolve));
	}).then(applySettings).then(() => {
		ready = true;
	});

	// Open search pages must not go on with other cookies than they were loaded with. Otherwise Google
	// could connect the account with the search ID.
	let leaveSearches = (filter, leave, callback = () => {}) => {
		chrome.tabs.query({}, (tabs) => {
			callback();
			for(let tab of tabs) {
				if(tab.url !== undefined && isSearchUrl(tab.url) && filter(tab)) {
					leftTabs.set(tab.id, {isNextRequested: false});
					leave(tab);
				}
			}
		});
	};

	let onTabComplete = (id) => {
		// Requests of the outdated page may arrive even later
		let leftTab = leftTabs.get(id);
		setTimeout(() => {
			if(leftTabs.get(id) === leftTab) {
				leftTabs.delete(id);
			}
		}, 3000);
	};

	// Chats are saved automatically if the search ID is kept, but never in private windows
	let savesChats = (tab) => enabled && searchCookies.persistent && !tab.incognito;
	let watchTab = (tab) => {
		if(savesChats(tab) && tab.url !== undefined && isSearchUrl(tab.url)) {
			runInTab(tab.id, {file: 'page.js'}, () => runInTab(tab.id, {code: 'watchChat();'}));
		}
	};
	chrome.tabs.onUpdated.addListener((id, change, tab) => {
		if(change.status == 'complete') {
			onTabComplete(id);
			watchTab(tab);
		}
	});

	// Pages that were loaded before the add-on, e.g. because it has just been installed
	loaded.then(() => {
		leaveSearches((tab) => enabled && !tab.discarded && !loadedTabs.has(tab.id), (tab) => chrome.tabs.reload(tab.id));
	});

	// A chat can only be continued with the same search ID
	let save = (answers) => {
		savedAnswers.update(Object.assign({session: enabled ? searchCookies.session : null}, answers));
	};

	// Listen for messages from the pages of the add-on and from the search page
	chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
		switch(msg.action) {
			case 'settingsChanged':
				applySettings();
				break;
			case 'chatChanged':
				if(savesChats(sender.tab) && isSearchUrl(msg.answers.url) && Date.now()-deleted > 3000) {
					save(msg.answers);
				}
				break;
			case 'getAnswers':
				loaded.then(() => sendResponse(savedAnswers.list));
				return true; // Keep channel open for response
			case 'getAnswer':
				loaded.then(() => {
					let entry = savedAnswers.get(msg.id);
					sendResponse({
						entry: entry,
						canContinue: enabled && entry !== undefined && entry.chat && entry.session === searchCookies.session,
					});
				});
				return true;
			case 'saveAnswers':
				save(msg.answers);
				sendResponse(savedAnswers.list);
				break;
			case 'removeAnswers':
				sendResponse(savedAnswers.remove(msg.id));
				break;
			case 'restoreAnswers':
				savedAnswers.restore(msg.entry, msg.position);
				break;
			case 'deleteData':
				// The open pages contain data that is connected with the previous ID
				let isAnonymous = (tab) => enabled || anonymousTabs.has(tab.id);
				leaveSearches(isAnonymous, (tab) => chrome.tabs.update(tab.id, {
					url: 'https://www.'+(getGoogleSite(tab.url) || 'google.com')+'/',
				}), () => {
					deleted = Date.now();
					searchCookies.clear();
					savedAnswers.clear();
					clearLocalStorage(sendResponse);
				});
				return true;
		}
	});

	// The first requests may be sent before the settings are loaded, e.g. when the browser restores
	// its tabs. Firefox holds them back until the promise is resolved.
	let whenReady = (handler) => (details) => {
		return ready ? handler(details) : loaded.then(() => handler(details));
	};
	let onRequest = (details) => {
		if(details.type == 'main_frame') {
			loadedTabs.add(details.tabId);
			if(leftTabs.has(details.tabId)) {
				leftTabs.get(details.tabId).isNextRequested = true;
			}
			if(anonymousTabs.delete(details.tabId)) {
				leftTabs.set(details.tabId, {isNextRequested: true});
			}
		} else if(leftTabs.size > 0 && isSearchRequest(details)) {
			// The outdated page may still send statistics while the next one is loading, sometimes
			// without a tab
			let leftTab = leftTabs.get(details.tabId);
			if(leftTab !== undefined ? !leftTab.isNextRequested || isStatistics(details) :
				details.tabId == -1 && isStatistics(details)) {
				return {cancel: true};
			}
		}

		if(!enabled && !anonymousTabs.has(details.tabId)) {
			filtered.delete(details.requestId);
			return;
		}
		filtered.set(details.requestId, Date.now());
		return filterRequest(details, whitelist, searchCookies);
	};
	let onResponse = (details) => {
		// The add-on may have been turned on or off since the request was sent
		if(filtered.has(details.requestId)) {
			let isOutdated = filtered.get(details.requestId) <= deleted;
			return filterResponse(details, searchCookies, isOutdated);
		}
	};

	chrome.webRequest.onBeforeSendHeaders.addListener(
		whenReady(onRequest),
		{
			urls: ['<all_urls>'],
		},
		getExtraInfoSpec('requestHeaders', chrome.webRequest.OnBeforeSendHeadersOptions),
	);
	chrome.webRequest.onHeadersReceived.addListener(
		whenReady(onResponse),
		{
			urls: ['<all_urls>'],
		},
		getExtraInfoSpec('responseHeaders', chrome.webRequest.OnHeadersReceivedOptions),
	);

	for(let event of [
		chrome.webRequest.onBeforeRedirect,
		chrome.webRequest.onCompleted,
		chrome.webRequest.onErrorOccurred,
	]) {
		event.addListener((details) => {
			filtered.delete(details.requestId);
		}, {
			urls: ['<all_urls>'],
		});
	}

	// Forget the private ID together with the last private window
	if(!chrome.windows) {
		return; // Firefox for Android
	}
	chrome.windows.onRemoved.addListener(() => {
		chrome.windows.getAll((windows) => {
			if(!windows.some((window) => window.incognito)) {
				searchCookies.clearPrivate();
			}
		});
	});
};

// Run a script in a tab. The callback is not called if the tab doesn't allow scripts.
function runInTab(id, script, callback = () => {}) {
	chrome.tabs.executeScript(id, script, (results) => {
		if(!chrome.runtime.lastError) {
			callback(results && results[0]);
		}
	});
}

// For Chrome we have to use "extraHeaders" to get the cookie headers
function getExtraInfoSpec(headers, options) {
	let extraInfoSpec = ['blocking', headers];
	if(options && options.hasOwnProperty('EXTRA_HEADERS')) {
		extraInfoSpec.push('extraHeaders');
	}
	return extraInfoSpec;
}

// Delete the data that search pages have saved in the browser. Requires an optional permission. The
// callback receives whether the data has been deleted.
function clearLocalStorage(callback) {
	if(!chrome.browsingData) {
		callback(false);
		return;
	}
	let hosts = [];
	for(let permission of chrome.runtime.getManifest().permissions) {
		let m = /^\*:\/\/\*\.(google\..*)\/\*$/.exec(permission);
		if(m !== null) {
			for(let subdomain of ['', 'www.', 'images.', 'lens.', 'news.', 'books.', 'scholar.']) {
				hosts.push(subdomain+m[1]);
			}
		}
	}
	chrome.browsingData.remove({hostnames: hosts}, {localStorage: true}, () => {
		callback(!chrome.runtime.lastError);
	});
}

/* Requests */
// Replace the cookies of the browser with the cookies for searches
function filterRequest(details, whitelist, searchCookies) {
	// Check if search request
	if(!isSearchRequest(details)) {
		return;
	}

	// Scripts on the search page can read some of the account cookies and send a hash of them
	let headers = details.requestHeaders.filter((header) => {
		return !['authorization', 'x-goog-authuser'].includes(header.name.toLowerCase());
	});
	let changed = headers.length < details.requestHeaders.length;

	// Remove unwanted cookies
	let c = getHeader(headers, 'Cookie');
	let cookies = getWhitelistedCookies(c.v, whitelist.filter((name) => !searchCookies.has(name)));

	// Add search ID
	let jar = getJar(details);
	if(jar !== null) {
		cookies = [cookies, searchCookies.get(jar, whitelist, new URL(details.url).pathname)]
			.filter((v) => v != '').join('; ');
	}

	if(c.i != -1) {
		headers[c.i].value = cookies;
	} else if(cookies != '') {
		headers.push({name: 'Cookie', value: cookies});
	} else if(!changed) {
		return;
	}
	return {
		requestHeaders: headers
	};
}

// Keep the search ID away from the cookies of the browser. It's not saved if the response is outdated.
function filterResponse(details, searchCookies, isOutdated = false) {
	if(!isSearchRequest(details)) {
		return;
	}

	let jar = isOutdated ? null : getJar(details);
	let headers = [];
	let changed = false;
	for(let header of details.responseHeaders) {
		if(header.name.toLowerCase() != 'set-cookie') {
			headers.push(header);
			continue;
		}

		// Firefox may combine multiple cookies into one header
		let cookies = header.value.split('\n');
		let otherCookies = cookies.filter((cookie) => !searchCookies.set(jar, cookie));
		if(otherCookies.length > 0) {
			headers.push({name: header.name, value: otherCookies.join('\n')});
		}
		changed = changed || otherCookies.length < cookies.length;
	}
	if(changed) {
		return {
			responseHeaders: headers
		};
	}
}

function isStatistics(details) {
	return details.type == 'beacon' || details.type == 'ping' || /\/(gen_204|log)\?/.test(details.url);
}

// Returns the name of the cookie jar for the request or null if the request must not carry an ID
function getJar(details) {
	if(details.type == 'main_frame') {
		// Pages of other Google services know the account, e.g. when a link in Gmail is opened. Forms on
		// other websites must not be able to act on behalf of the user.
		let origin = details.originUrl || details.initiator;
		if(origin && !isSearchPage(origin) && (getGoogleSite(origin) !== null ||
			(details.method !== undefined && details.method != 'GET'))) {
			return null;
		}
	} else {
		// Searches may be embedded into other websites, so check the page in the address bar
		let ancestors = details.frameAncestors || [];
		let page = ancestors.length > 0 ? ancestors[ancestors.length-1].url :
			details.documentUrl || details.initiator;
		if(!page || !isSearchPage(page)) {
			return null;
		}
	}
	let site = getGoogleSite(details.url);
	if(site === null) {
		return null;
	}

	// Separate jar for each country domain, container and for private windows, like in the browser
	let store = details.incognito ? 'private' : (details.cookieStoreId || 'default');
	return store+' '+site;
}

/* Settings */
function getSettings(callback) {
	let settings = new Settings();
	settings.load(() => callback(settings));
}

// Generate whitelist from settings
function getWhitelist(settings) {
	let whitelist = REQUIRED_COOKIES.slice();
	for(let [name, cookie] of settings.getAll()) {
		if(cookie.value == 1 && !cookie.separate) {
			whitelist.push(cookie.name);
		}
	}
	return whitelist;
}

/* Cookies */
function getWhitelistedCookies(cookies, whitelist) {
	// Check for empty whitelist
	if(whitelist.length == 0) {
		return '';
	}

	// Split cookies and check each name (case sensitive)
	let parts = cookies.split('; ');
	let newParts = [];
	for(let part of parts) {
		for(let cookie of whitelist) {
			if(part.startsWith(cookie+'=')) {
				newParts.push(part);
				break;
			}
		}
	}
	return newParts.join('; ');
}

// Returns an object where i is header index and v is the header value. If the
// header does not exist, i will be -1.
function getHeader(headers, name) {
	name = name.toLowerCase();
	for(let i in headers) {
		if(headers[i].name.toLowerCase() == name) {
			return {i: i, v: headers[i].value};
		}
	}
	return {i: -1, v: ''};
}

/* URLs */
function isSearchRequest(details) {
	// Block all requests made from a search page and from the frames in it, e.g. the CAPTCHA. Currently
	// only works in Firefox.
	let documents = (details.frameAncestors || []).map((frame) => frame.url);
	if(details.documentUrl !== undefined) {
		documents.push(details.documentUrl);
	}
	if(documents.some(isSearchUrl)) {
		return true;
	}

	// Check for search URL
	return isSearchUrl(details.url);
}

// If URL considered a Google search URL. The rules are too complex for a single regex.
function isSearchUrl(url) {
	// Split URL components
	let c = splitUrlComponents(url);
	if(c === false) {
		// No Google domain
		return false;
	}

	// Check subdomains
	if(![
		'',
		'www',
		'images',
		'suggestqueries',
		'search',
		'encrypted',
		'news',
		'video',
		'books',
		'scholar',
	].includes(c.subdomain)) {
		return false;
	}

	// Remove trailing slash
	let path = c.path;
	if(path.endsWith('/')) {
		path = path.substr(0, path.length-1);
	}

	// Check first components
	let firstComp = getFirstPart(path, '/');
	if([
		'', // Homepage
		'webhp', // Homepage
		'preferences', // Block for search settings to not get influenced by account settings
		'safesearch',
		'advanced_search',
		'setprefs',
		'complete', // Autocomplete
		'sorry', // CAPTCHA, sends search URL
		'gen_204', // Tracker, sends ei
		'client_204', // Tracker, sends ei
	].includes(firstComp)) {
		return true;
	}

	// Check search
	let lastComp = getLastPart(path, '/');
	if(lastComp == 'search') {
		return true;
	}

	// Async
	if(firstComp == 'async') {
		if([
			'irc', // Sends query
			'ecr', // Sends ei
			'bgasy', // Sends ei
		].includes(lastComp)) {
			return true;
		}
	}

	// Google News
	if(c.subdomain == 'news') {
		if(lastComp == 'batchexecute') {
			return true;
		}
	}

	// Google Scholar
	if(c.subdomain == 'scholar') {
		if([
			'scholar',
			'scholar_complete',
		].includes(lastComp)) {
			return true;
		}
	}
	return false;
}

// Stricter than isSearchUrl(), which also accepts other domains like "google.example.com"
function isSearchPage(url) {
	return isSearchUrl(url) && getGoogleSite(url) !== null;
}

// Returns the Google domain that cookies are shared on, e.g. "google.co.uk"
function getGoogleSite(url) {
	let m = /^https:\/\/(?:[a-z0-9-]+\.)*(google\.(?:com?\.)?[a-z]{2,3})(?:[:\/?#]|$)/.exec(url.toLowerCase());
	return m === null ? null : m[1];
}

// getFirstPart and getLastPart perform better than str.split()...
function getFirstPart(str, sep) {
	let i = str.indexOf(sep);
	if(i === -1) {
		return str
	}
	return str.substr(0, i);
}

function getLastPart(str, sep) {
	let i = str.lastIndexOf(sep);
	if(i === -1) {
		return str
	}
	return str.substr(i+1);
}

// Splits an URL into subdomain, path and search query components. Only handles Google domains. The
// leading slash for path and question mark for query string are omitted. All returned components
// are in lowercase.
function splitUrlComponents(url) {
	url = url.toLowerCase();

	// Regex: https://regex101.com/r/xArIzJ/6
	let re = /^https?:\/\/(?:([a-z]+)\.)?google\.(?:[a-z.]+)\/?(.*?)$/;
	let m = re.exec(url);
	if(m === null) {
		return false;
	}

	// Split path and query string
	let path = '';
	let query = '';
	let pathquery = m[2];
	let i = pathquery.indexOf('?');
	if(i === -1) {
		path = pathquery;
	} else {
		path = pathquery.substr(0, i);
		query = pathquery.substr(i+1);
	}

	return {
		subdomain: m[1] === undefined ? '' : m[1],
		path: path,
		query: query,
	};
}

// Make functions available for tests
if(typeof(module) !== 'undefined') {
	module.exports.getWhitelistedCookies = getWhitelistedCookies;
	module.exports.isSearchUrl = isSearchUrl;
	module.exports.filterRequest = filterRequest;
	module.exports.filterResponse = filterResponse;
	module.exports.getGoogleSite = getGoogleSite;
}
