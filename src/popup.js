'use strict';

function byId(id) {
	return document.getElementById(id);
}

function localize(messages) {
	for(let [id, name] of messages) {
		byId(id).textContent = chrome.i18n.getMessage(name);
	}
}

localize([
	// [element ID, message name]
	['enabledLabel', 'popupEnabled'],
	['disabledHint', 'popupDisabledHint'],
	['options', 'popupOptions'],
]);

let settings = new Settings();
settings.load(() => {
	byId('enabled').checked = settings.enabled;
	update();
});

function update() {
	byId('disabledHint').hidden = settings.enabled;
}

byId('enabled').addEventListener('change', (event) => {
	settings.setEnabled(event.target.checked);
	update();
});

byId('options').addEventListener('click', (event) => {
	event.preventDefault();
	chrome.runtime.openOptionsPage();
	window.close();
});
