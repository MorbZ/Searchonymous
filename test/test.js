'use strict';

let assert = require('assert');
let searchonymous = require('../src/background.js');
let SearchCookies = require('../src/cookies.js').SearchCookies;
let Settings = require('../src/settings.js').Settings;
let SavedAnswers = require('../src/answers.js').SavedAnswers;

describe('Whitelist Cookie', () => {
	let tests = [
		/*[
			Name,
			Whitelist,
			Input cookies,
			Expected output cookies,
		],*/
		[
			'Empty whitelist',
			[],
			'CONSENT=WP.276asd; 1P_JAR=2019-2-17-20; NID=160=ZFBK',
			'',
		],
		[
			'Empty string',
			['NID', 'CONSENT'],
			'',
			'',
		],
		[
			'Only NID and CONSENT',
			['NID', 'CONSENT'],
			'CONSENT=WP.276asd; 1P_JAR=2019-2-17-20; NID=160=ZFBK',
			'CONSENT=WP.276asd; NID=160=ZFBK',
		],
		[
			'Semicolon',
			['COOK1', 'COOK2', 'asd'],
			'COOK1=hello; COOK2=worl;d; asd=dsa',
			'COOK1=hello; COOK2=worl;d; asd=dsa',
		],
		[
			'Same name',
			['COOK'],
			'COOK=hello; COOK=worl;d; COOK=dsa',
			'COOK=hello; COOK=worl;d; COOK=dsa',
		],
	];
	for(let test of tests) {
		it(test[0], () => {
			assert.equal(searchonymous.getWhitelistedCookies(test[2], test[1]), test[3]);
		});
	}
});

describe('Search ID', () => {
	const NOW = Date.UTC(2026, 0, 1);
	const EXPIRES = '; expires=Thu, 01-Jan-2099 00:00:00 GMT; path=/; domain=.google.com; Secure; HttpOnly';
	let stored;
	let searchCookies;

	beforeEach(() => {
		stored = {};
		global.chrome = {storage: {local: {
			get: (key, callback) => callback(JSON.parse(JSON.stringify(stored))),
			set: (items) => Object.assign(stored, JSON.parse(JSON.stringify(items))),
			remove: (keys) => [].concat(keys).forEach((key) => delete stored[key]),
		}}};
		searchCookies = new SearchCookies();
	});
	afterEach(() => {
		delete global.chrome;
	});

	let search = (more = {}) => Object.assign({
		type: 'main_frame',
		url: 'https://www.google.com/search?q=asd',
		cookieStoreId: 'firefox-default',
	}, more);
	let response = (cookies, more) => searchonymous.filterResponse(search(Object.assign({
		responseHeaders: [{name: 'Content-Type', value: 'text/html'}].concat(
			cookies.map((value) => ({name: 'Set-Cookie', value: value}))),
	}, more)), searchCookies);
	let request = (cookie, more, whitelist = ['SOCS']) => {
		let details = search(Object.assign({
			requestHeaders: cookie === null ? [] : [{name: 'Cookie', value: cookie}],
		}, more));
		let result = searchonymous.filterRequest(details, whitelist, searchCookies);
		let header = (result ? result.requestHeaders : details.requestHeaders)
			.find((h) => h.name == 'Cookie');
		return header === undefined ? null : header.value;
	};

	it('Replaces the ID of the browser', () => {
		response(['__Secure-ENID=search'+EXPIRES]);
		assert.equal(request('SID=account; __Secure-ENID=browser; NID=browser; SOCS=1'),
			'SOCS=1; __Secure-ENID=search');
	});
	it('Without browser cookies', () => {
		assert.equal(request(null), null);
		response(['NID=search'+EXPIRES]);
		assert.equal(request(null), 'NID=search');
	});
	it('Does not reach the browser', () => {
		let result = response(['__Secure-ENID=1'+EXPIRES, 'OTHER=2', 'AEC=3'+EXPIRES+'\nMORE=4']);
		assert.deepEqual(result.responseHeaders, [
			{name: 'Content-Type', value: 'text/html'},
			{name: 'Set-Cookie', value: 'OTHER=2'},
			{name: 'Set-Cookie', value: 'MORE=4'},
		]);
	});
	it('Other responses are not changed', () => {
		assert.equal(response(['OTHER=2']), undefined);
		assert.equal(response(['NID=1'+EXPIRES], {url: 'https://mail.google.com/mail/'}), undefined);
		assert.equal(request('SID=account', {url: 'https://mail.google.com/mail/'}), 'SID=account');
		assert.equal(request(null), null);
	});
	it('Deleted and expired cookies', () => {
		searchCookies.set('jar', 'NID=1; Max-Age=10', NOW);
		assert.equal(searchCookies.get('jar', [], '/', NOW+9000), 'NID=1');
		assert.equal(searchCookies.get('jar', [], '/', NOW+11000), '');
		searchCookies.set('jar', 'NID=; expires=Mon, 01-Jan-1990 00:00:00 GMT', NOW);
		assert.equal(searchCookies.get('jar', [], '/', NOW), '');
	});
	it('Separate for domains, containers and private windows', () => {
		response(['NID=1'+EXPIRES]);
		for(let more of [
			{url: 'https://www.google.de/search?q=asd'},
			{cookieStoreId: 'firefox-container-1'},
			{cookieStoreId: 'firefox-private', incognito: true},
		]) {
			assert.equal(request('SID=account', more), '');
		}
		assert.equal(request('SID=account', {url: 'https://images.google.com/'}), 'NID=1');
	});
	it('Not sent for searches embedded in other websites', () => {
		response(['NID=1'+EXPIRES]);
		let more = {type: 'image', documentUrl: 'https://example.com/'};
		assert.equal(request('SID=account', more), '');
		assert.equal(request(null, more), null);

		// Neither accepted
		assert.deepEqual(response(['NID=2'+EXPIRES], more).responseHeaders.length, 1);
		assert.equal(request(null), 'NID=1');
	});
	it('Not sent for frames in other websites', () => {
		response(['NID=1'+EXPIRES]);
		let more = {type: 'xmlhttprequest', documentUrl: 'https://www.google.com/webhp?igu=1'};
		assert.equal(request('SID=account', more), 'NID=1');
		more.frameAncestors = [{url: 'https://example.com/'}];
		assert.equal(request('SID=account', more), '');
	});
	it('Not sent if opened from other services', () => {
		response(['NID=1'+EXPIRES]);
		for(let [more, expected] of [
			[{originUrl: 'https://mail.google.com/mail/u/0/'}, ''],
			[{originUrl: 'https://accounts.google.com/Logout'}, ''],
			[{originUrl: 'https://www.google.com/search?q=1', method: 'POST'}, 'NID=1'],
			[{originUrl: 'https://example.com/', method: 'GET'}, 'NID=1'],
			[{originUrl: 'https://example.com/', method: 'POST'}, ''],
			[{originUrl: 'https://google.example.com/', method: 'POST'}, ''],
			[{method: 'GET'}, 'NID=1'],
		]) {
			assert.equal(request('SID=account', more), expected, JSON.stringify(more));
		}
	});
	it('CAPTCHA inside of a search page', () => {
		const SORRY = 'https://www.google.com/sorry/index?continue=https://www.google.com/search';
		const ANCHOR = 'https://www.google.com/recaptcha/enterprise/anchor?k=1';
		let anchor = {type: 'sub_frame', url: ANCHOR, documentUrl: SORRY, frameAncestors: [{url: SORRY}]};
		let reload = {type: 'xmlhttprequest', method: 'POST', documentUrl: ANCHOR, frameAncestors: [{url: SORRY}],
			url: 'https://www.google.com/recaptcha/enterprise/reload?k=1'};
		response(['NID=1'+EXPIRES]);
		assert.equal(response(['_GRECAPTCHA=2; Path=/recaptcha; Secure; HttpOnly'], anchor).responseHeaders.length, 1);
		for(let more of [anchor, reload]) {
			assert.equal(request('SID=account; _GRECAPTCHA=browser', more), 'NID=1; _GRECAPTCHA=2');
		}
		assert.equal(request('SID=account'), 'NID=1');

		// Same frame in another website
		let more = {type: 'script', url: ANCHOR, documentUrl: ANCHOR, frameAncestors: [{url: 'https://example.com/'}]};
		assert.equal(request('SID=account', more), 'SID=account');
	});
	it('Solved CAPTCHA can be blocked', () => {
		response(['GOOGLE_ABUSE_EXEMPTION=1; path=/; domain=google.com']);
		let cookie = 'GOOGLE_ABUSE_EXEMPTION=browser';
		assert.equal(request(cookie, {}, ['GOOGLE_ABUSE_EXEMPTION']), 'GOOGLE_ABUSE_EXEMPTION=1');
		assert.equal(request(cookie, {}, []), '');
	});
	it('Hash of the account cookies is removed', () => {
		let headers = (more) => {
			let details = search(Object.assign({requestHeaders: [
				{name: 'Authorization', value: 'SAPISIDHASH 1_2'},
				{name: 'X-Goog-AuthUser', value: '0'},
				{name: 'Accept', value: '*/*'},
			]}, more));
			let result = searchonymous.filterRequest(details, [], searchCookies);
			return (result || details).requestHeaders.map((h) => h.name);
		};
		let more = {type: 'xmlhttprequest', url: 'https://play.google.com/log', documentUrl: 'https://www.google.com/search?q=1'};
		assert.deepEqual(headers(more), ['Accept']);
		more.documentUrl = 'https://mail.google.com/mail/';
		assert.equal(headers(more).length, 3);
	});
	it('Settings are not overwritten if they can\'t be read', () => {
		let writes = 0;
		let result;
		chrome.storage.sync = {get: (key, callback) => callback(result), set: () => writes++};
		let settings = new Settings();
		settings.load(() => {});
		assert.equal(settings.failed, true);
		assert.equal(writes, 0);

		result = {};
		settings = new Settings();
		settings.load(() => {});
		assert.equal(settings.failed, false);
		assert.equal(writes, 4);
	});
	it('Not sent unencrypted or to other domains', () => {
		for(let [url, site] of [
			['https://www.google.com/search', 'google.com'],
			['https://google.co.uk', 'google.co.uk'],
			['https://ogads-pa.clients6.google.com/a', 'google.com'],
			['https://www.google.com.au:443/a', 'google.com.au'],
			['https://www.google.cat/', 'google.cat'],
			['http://www.google.com/search', null],
			['https://google.example.com/search', null],
			['https://www.google.com.example.com/search', null],
			['https://notgoogle.com/search', null],
			['https://example.com/https://www.google.com/search', null],
		]) {
			assert.equal(searchonymous.getGoogleSite(url), site, url);
		}
	});
	it('Forgotten by default', () => {
		response(['NID=1'+EXPIRES]);
		assert.deepEqual(stored, {});
	});
	it('Kept if enabled, except for private windows', () => {
		searchCookies.setPersistent(true);
		response(['NID=1'+EXPIRES]);
		response(['NID=2'+EXPIRES], {incognito: true});
		assert.deepEqual(Object.keys(stored.searchCookies), ['firefox-default google.com']);

		// Restart
		searchCookies = new SearchCookies();
		searchCookies.load(() => {});
		assert.equal(request(null), 'NID=1');

		// Disable again
		searchCookies.setPersistent(false);
		assert.deepEqual(stored, {});
		assert.equal(request(null), 'NID=1');
	});
	it('Session changes if the ID is lost', () => {
		let restart = (now) => {
			let session = searchCookies.session;
			searchCookies = new SearchCookies();
			searchCookies.session = now;
			searchCookies.load(() => {});
			return searchCookies.session === session;
		};
		assert.equal(restart(1), false);
		searchCookies.setPersistent(true);
		assert.equal(restart(2), true);
		searchCookies.setPersistent(false);
		assert.equal(restart(3), false);
	});
	it('Not overwritten if it can\'t be read', () => {
		stored = {searchCookies: {jar: {}}};
		chrome.storage.local.get = (key, callback) => callback(undefined);
		searchCookies.load(() => {});
		searchCookies.setPersistent(true);
		response(['NID=1'+EXPIRES]);
		assert.deepEqual(stored, {searchCookies: {jar: {}}});
		assert.equal(request(null), 'NID=1');
	});
	it('Can be deleted', () => {
		searchCookies.setPersistent(true);
		response(['NID=1'+EXPIRES]);
		searchCookies.clear();
		assert.equal(request(null), null);
		assert.deepEqual(stored.searchCookies, {});
	});
	it('Not saved from outdated responses', () => {
		let details = search({responseHeaders: [{name: 'Set-Cookie', value: 'NID=1'+EXPIRES}]});
		assert.deepEqual(searchonymous.filterResponse(details, searchCookies, true).responseHeaders, []);
		assert.equal(request(null), null);
	});
	it('Private ID can be forgotten', () => {
		response(['NID=1'+EXPIRES]);
		response(['NID=2'+EXPIRES], {incognito: true});
		assert.equal(request(null, {incognito: true}), 'NID=2');
		searchCookies.clearPrivate();
		assert.equal(request(null, {incognito: true}), null);
		assert.equal(request(null), 'NID=1');
	});
});

describe('Saved AI answers', () => {
	let saved;
	beforeEach(() => {
		global.chrome = {storage: {local: {set: () => {}}}};
		saved = new SavedAnswers();
	});
	afterEach(() => {
		delete global.chrome;
	});

	let turns = (str) => str.split(' ').filter((s) => s != '').map((s) => {
		// "A1" => Question "A", answer "A1"
		return {question: s[0].replace('-', ''), blocks: [['p', s]]};
	});
	let update = (id, str, now, url = '') => saved.update({id: id, url: url, title: str, turns: turns(str)}, now);
	let texts = (id) => saved.get(id).turns.map((turn) => turn.blocks[0][1]).join(' ');

	for(let [name, before, after, expected] of [
		['New question', 'A1', 'A1 B1', 'A1 B1'],
		['Answer completed', 'A1 B1', 'A1 B2', 'A1 B2'],
		['Not completely loaded', 'A1 B1 C1', 'A1', 'A1 B1 C1'],
		['Only last questions loaded', 'A1 B1 C1', 'B1 C1 D1', 'A1 B1 C1 D1'],
		['Same question twice', 'A1 B1 A2', 'A1 B1 A2 C1', 'A1 B1 A2 C1'],
		['Question changed', 'A1 B1', 'A1 C1', 'A1 C1'],
		['No common question', 'A1 B1', 'C1 D1', 'A1 B1 C1 D1'],
		['Questions not readable', 'A1 -x -y', '-y -z', 'A1 -x -y -z'],
		['Answer completed, not readable', '-x', '-xy', '-xy'],
	]) {
		it(name, () => {
			update('1', before, 1);
			update('1', after, 2);
			assert.equal(texts('1'), expected);
			assert.equal(saved.list.length, 1);
		});
	}
	it('Latest entry first', () => {
		update('1', 'A1', 1);
		update('2', 'B1', 2);
		assert.deepEqual(saved.list.map((entry) => entry.id), ['2', '1']);

		// Just opened again
		update('1', 'A1', 3, 'new');
		assert.deepEqual(saved.list.map((entry) => entry.id), ['2', '1']);
		assert.equal(saved.get('1').time, 1);
		assert.equal(saved.get('1').url, 'new');

		update('1', 'A1 C1', 4);
		assert.deepEqual(saved.list.map((entry) => entry.id), ['1', '2']);
		assert.equal(saved.get('1').title, 'A1');
	});
	it('Delete and undo', () => {
		update('1', 'A1', 1);
		update('2', 'B1', 2);
		let entry = saved.get('1');
		assert.equal(saved.remove('3'), -1);
		let position = saved.remove('1');
		assert.equal(saved.get('1'), undefined);
		saved.restore(entry, position);
		assert.deepEqual(saved.list.map((entry) => entry.id), ['2', '1']);
	});
});

describe('Google search URL', () => {
	let tests = [
		/*[
			Name,
			URL,
			Is Google search URL,
		],*/
		[
			'Homepage',
			'https://www.google.com/',
			true,
		],
		[
			'Homepage',
			'https://video.google.com/webhp?asd',
			true,
		],
		[
			'Homepage False',
			'https://video.google.com/webhptest?asd',
			false,
		],
		[
			'Homepage',
			'http://google.com',
			true,
		],
		[
			'Search',
			'https://www.google.com/search?q=adads',
			true,
		],
		[
			'Search',
			'https://www.google.com/search/?q=adads',
			true,
		],
		[
			'Search False',
			'https://www.google.com/searchtest?q=adads',
			false,
		],
		[
			'Images Home',
			'https://images.google.com/',
			true,
		],
		[
			'Images Autocomplete',
			'https://images.google.com/complete/search?q=asd&psi=123',
			true,
		],
		[
			'Favicon',
			'https://www.google.com/favicon.ico',
			false,
		],
		[
			'Consent',
			'https://consent.google.com/status?continue=https://www.google.com&pc=s&timestamp=123&gl=DE',
			false,
		],
		[
			'Image',
			'https://encrypted-tbn0.gstatic.com/images?q=tbn:asd-asd',
			false,
		],
		[
			'Asset',
			'https://www.google.de/images/nav_logo242.png',
			false,
		],
		[
			'Preferences',
			'https://www.google.de/preferences?hl=de&prev=https://www.google.de/search?source',
			true,
		],
		[
			'SafeSearch',
			'https://www.google.com/safesearch',
			true,
		],
		[
			'Advanced Search',
			'https://www.google.com/advanced_search?q=asd',
			true,
		],
		[
			'Set Preferences',
			'https://www.google.com/setprefs?sig=123=&submit2=Save+Preferences&hl=en&lang=en&lr=lang_en&safeui=images&num=30',
			true,
		],
		[
			'Autocomplete',
			'https://www.google.at/complete/search?q&cp=0&client=psy-ab&xssi=t&gs_ri=gws-wiz&hl=de&authuser=0&psi=',
			true,
		],
		[
			'Autocomplete False',
			'https://www.google.at/completetest/testsearch?q',
			false,
		],
		[
			'Suggest Query',
			'https://suggestqueries.google.com/complete/search?client=books&ds=bo&q=dfs&callback=_callbacks',
			true,
		],
		[
			'Maps',
			'https://www.google.com/maps/vt/pb=!2!1',
			false,
		],
		[
			'Searchbox',
			'https://www.google.com/images/searchbox_sprites283_hr.webp',
			false,
		],
		[
			'News', // Carries Search parameter in POST
			'https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=123&f.sid=123&bl=boq_dotssplashserver_20190208.02_p0&hl=en-US&gl=US&_reqid=123&rt=c',
			true,
		],
		[
			'Scholar',
			'https://scholar.google.com/scholar?hl=en&as_sdt=0,5&q=asd&btnG=',
			true,
		],
		[
			'Scholar Complete',
			'https://scholar.google.com.bd/scholar_complete?q=asd&hl=en&as_sdt=0,5&btnG=',
			true,
		],
		[
			'Scholar False',
			'https://scholar.google.de/gen_nid',
			false,
		],
		[
			'Account',
			'https://myaccount.google.com/?pli=1',
			false,
		],
		[
			'Mail',
			'https://mail.google.com/mail/u/2',
			false,
		],
		[
			'Youtube',
			'https://www.youtube.com/',
			false,
		],
		[
			'CAPTCHA',
			'https://www.google.com/sorry/index?continue=https://www.google.com/search%3Fq%3Dasd&q=asd',
			true,
		],
		[
			'Webmaster Tools',
			'https://www.google.com/webmasters/tools/home?hl=de',
			false,
		],
		[
			'Webmaster Tools Search',
			'https://search.google.com/_/SearchConsoleAggReportUi/mutate?ds.extension=123&sid=123',
			false,
		],
		[
			'XHR Async irc',
			'https://www.google.com/async/irc?q=asdd&async=iu:0,_id:irc_async,_pms:s,_fmt:pc',
			true,
		],
		[
			'XHR Async bgasy',
			'https://www.google.com/async/bgasy?ei=abc&yv=3&async=_fmt:jspb',
			true,
		],
		[
			'XHR Async ecr',
			'https://www.google.com/async/ecr?ei=abc&lei=123&yv=3&async=encoded_cache_key:abc,version_info:123,attempt:1,_fmt:jspb',
			true,
		],
		[
			'XHR Async False',
			'https://www.google.com/async/test?123',
			false,
		],
		[
			'XHR gen_204',
			'https://www.google.com/gen_204?s=web&t=aft&atyp=csi&ei=abc',
			true,
		],
		[
			'XHR client_204',
			'https://www.google.com/client_204?&atyp=i&biw=123&bih=123&ei=abc',
			true,
		],
	];

	for(let test of tests) {
		it(test[0], () => {
			assert.equal(searchonymous.isSearchUrl(test[1]), test[2]);
		})
	};
});
