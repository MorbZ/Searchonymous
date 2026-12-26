'use strict';

// Persistant storage of user settings
class Settings {
	constructor() {
		this.failed = false; // Whether the stored values couldn't be read
		this.enabled = true;
		this.s = new Map([
			[
				'allowNid',
				{
					locale: 'preferencesCookie',
					name: 'NID, __Secure-ENID, AEC',
					value: 0,
					separate: true, // Not taken from the cookies of the browser, see cookies.js
				},
			],
			[
				'allowConsent',
				{
					locale: 'consentCookie',
					name: 'CONSENT',
					value: 1,
				},
			],
			[
				'allowAbuseExemption',
				{
					locale: 'captchaCookie',
					name: 'GOOGLE_ABUSE_EXEMPTION',
					value: 1,
				}
			],
			[
				'allowCookieChoices',
				{
					locale: 'cookieChoicesCookie',
					name: 'SOCS',
					value: 1,
				}
			]
		]);
	}

	// Update value and send a notification
	update(name, value) {
		this.set(name, value);
		this.setStorage(name, value, () => this.notify());
	}

	// Turn the add-on on or off. This isn't synchronized, otherwise it would turn off the protection on
	// other computers unnoticed.
	setEnabled(enabled) {
		this.enabled = enabled;
		chrome.storage.local.set({enabled: enabled}, () => this.notify());
	}

	notify() {
		chrome.runtime.sendMessage({action: 'settingsChanged'});
	}

	// Update storage. Callback is called after value has been stored.
	setStorage(name, value, callback = () => {}) {
		let item = {};
		item[name] = value;
		chrome.storage.sync.set(item, callback);
	}

	// Update local map
	set(name, value) {
		let cookie = this.s.get(name);
		cookie.value = value;
		this.s.set(name, cookie);
	}

	get(name) {
		return this.s.get(name);
	}

	// Returns key/value tuples for setting
	getAll() {
		return this.s.entries();
	}

	// Load the settings. Setting values are available after callback is called.
	load(callback) {
		chrome.storage.sync.get(null, (items) => {
			if(!items) {
				// The storage can't be read. Use the default values but don't overwrite the stored ones.
				this.failed = true;
				items = {};
			}
			for(let [name, cookie] of this.s) {
				if(items[name] !== undefined) {
					// Use value that has already been stored
					this.set(name, items[name]);
				} else if(!this.failed) {
					// Initialize default value on storage
					this.setStorage(name, cookie.value);
				}
			}
			chrome.storage.local.get('enabled', (items) => {
				this.enabled = !items || items.enabled !== false;
				callback();
			});
		});
	}
}

// Make functions available for tests
if(typeof(module) !== 'undefined') {
	module.exports.Settings = Settings;
}
