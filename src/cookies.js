'use strict';

// Cookies that Google uses to recognize a signed-out visitor. Search settings and AI Mode chats are
// tied to them, and without them Google asks to solve a CAPTCHA every few searches.
const ID_COOKIES = [
	'NID',
	'__Secure-ENID',
	'AEC',
	'_GRECAPTCHA', // Used by the CAPTCHA
];

// Set after a CAPTCHA has been solved, can be blocked in the settings
const CAPTCHA_COOKIE = 'GOOGLE_ABUSE_EXEMPTION';

// Keeps the ID cookies for searches apart from the cookies of the browser. The browser sends its
// cookies to all Google services, including those where the user is signed in. Sharing the ID would
// allow Google to connect the searches with the account.
class SearchCookies {
	constructor() {
		// Jar name => {cookie name => {value, expires}}
		this.jars = {};
		this.persistent = false;
		this.session = Date.now(); // Changes whenever the cookies are lost
		this.failed = false; // Whether the stored cookies couldn't be read
	}

	// Load the cookies that have been kept from the last session
	load(callback) {
		chrome.storage.local.get(['searchCookies', 'searchSession'], (items) => {
			this.failed = !items;
			this.session = items && items.searchSession || this.session;
			this.jars = Object.assign({}, items && items.searchCookies, this.jars);
			callback();
		});
	}

	// Set whether the cookies are kept when the browser is closed
	setPersistent(persistent) {
		this.persistent = persistent;
		this.save();
	}

	save() {
		if(this.failed) {
			return; // Don't overwrite the stored cookies
		}
		if(!this.persistent) {
			chrome.storage.local.remove(['searchCookies', 'searchSession']);
			return;
		}

		let jars = {};
		for(let name of Object.keys(this.jars)) {
			// Private windows must not leave any traces
			if(!isPrivateJar(name) && Object.keys(this.jars[name]).length > 0) {
				jars[name] = this.jars[name];
			}
		}
		chrome.storage.local.set({searchCookies: jars, searchSession: this.session});
	}

	// Returns whether a cookie is kept here and must not be taken from the browser
	has(name) {
		return ID_COOKIES.includes(name) || name == CAPTCHA_COOKIE;
	}

	// Returns the content for the cookie header
	get(jar, whitelist = [], path = '/', now = Date.now()) {
		let cookies = this.jars[jar] || {};
		return Object.keys(cookies)
			.filter((name) => ID_COOKIES.includes(name) || whitelist.includes(name))
			.filter((name) => cookies[name].expires > now && path.startsWith(cookies[name].path))
			.map((name) => name+'='+cookies[name].value)
			.join('; ');
	}

	// Takes the value of a "Set-Cookie" header. Returns false if it's not one of the separate cookies.
	set(jar, header, now = Date.now()) {
		let cookie = parseSetCookie(header, now);
		if(!this.has(cookie.name)) {
			return false;
		}
		if(jar !== null) {
			let cookies = this.jars[jar] || (this.jars[jar] = {});
			if(cookie.expires > now) {
				cookies[cookie.name] = {
					value: cookie.value,
					expires: cookie.expires,
					path: cookie.path,
				};
			} else {
				delete cookies[cookie.name];
			}
			if(this.persistent && !isPrivateJar(jar)) {
				this.save();
			}
		}
		return true;
	}

	clear() {
		this.jars = {};
		this.session = Date.now();
		this.failed = false;
		this.save();
	}

	clearPrivate() {
		for(let name of Object.keys(this.jars)) {
			if(isPrivateJar(name)) {
				delete this.jars[name];
			}
		}
	}
}

// Jar names start with the cookie store, see getJar()
function isPrivateJar(name) {
	return name.startsWith('private ');
}

function parseSetCookie(header, now) {
	let parts = header.split(';');
	let i = parts[0].indexOf('=');
	let cookie = {
		name: parts[0].substr(0, i).trim(),
		value: parts[0].substr(i+1).trim(),
		expires: now + 24*60*60*1000, // Session cookie
		path: '/',
	};
	let maxAge = null;
	for(let part of parts.slice(1)) {
		let m = /^\s*(expires|max-age|path)\s*=\s*(.*?)\s*$/i.exec(part);
		if(m === null) {
			continue;
		}
		if(m[1].toLowerCase() == 'max-age') {
			maxAge = parseInt(m[2]);
		} else if(m[1].toLowerCase() == 'path') {
			cookie.path = m[2].startsWith('/') ? m[2] : '/';
		} else if(!isNaN(Date.parse(m[2].replace(/-/g, ' ')))) {
			cookie.expires = Date.parse(m[2].replace(/-/g, ' '));
		}
	}
	if(maxAge !== null && !isNaN(maxAge)) {
		cookie.expires = now + maxAge*1000;
	}
	return cookie;
}

// Make functions available for tests
if(typeof(module) !== 'undefined') {
	module.exports.SearchCookies = SearchCookies;
}
