'use strict';

function byId(id) {
	return document.getElementById(id);
}

for(let [id, name] of [
	// [element ID, message name]
	['enabledLabel', 'popupEnabled'],
	['disabledHint', 'popupDisabledHint'],
	['keepLabel', 'popupKeep'],
	['answersLabel', 'popupAnswers'],
	['noAnswers', 'popupNoAnswers'],
	['options', 'popupOptions'],
]) {
	byId(id).textContent = chrome.i18n.getMessage(name);
}

let settings = new Settings();
settings.load(() => {
	byId('enabled').checked = settings.enabled;
	byId('keep').checked = settings.get('allowNid').value == 1;
	update();
	chrome.runtime.sendMessage({action: 'getAnswers'}, (list) => {
		showAnswers(list);
		findAnswers(list);
	});
});

function update() {
	byId('disabledHint').hidden = settings.enabled;
	byId('keep').disabled = !settings.enabled;
}

byId('enabled').addEventListener('change', (event) => {
	settings.setEnabled(event.target.checked);
	update();
});

byId('keep').addEventListener('change', (event) => {
	settings.update('allowNid', event.target.checked ? 1 : 0);
});

byId('options').addEventListener('click', (event) => {
	event.preventDefault();
	chrome.runtime.openOptionsPage();
	window.close();
});

function getCurrentTab(callback) {
	chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
		if(tabs.length > 0) {
			callback(tabs[0]);
		}
	});
}

/* AI answers */
// Offer to save the answer on the current page
function findAnswers(list) {
	getCurrentTab((tab) => {
		if(tab.incognito || tab.url === undefined || !isSearchUrl(tab.url)) {
			return;
		}
		runInTab(tab.id, {file: 'page.js'}, (answers) => {
			if(!answers) {
				return;
			}

			// Chats are usually saved automatically
			let saved = list.find((entry) => entry.id === answers.id);
			let isAutomatic = answers.chat && settings.enabled && settings.get('allowNid').value == 1;
			if(isAutomatic || (saved !== undefined && saved.turns.length >= answers.turns.length)) {
				return;
			}
			let button = byId('save');
			button.textContent = chrome.i18n.getMessage(answers.chat ? 'popupSaveChat' : 'popupSaveAnswer');
			button.hidden = false;
			button.addEventListener('click', () => {
				button.hidden = true;
				chrome.runtime.sendMessage({action: 'saveAnswers', answers: answers}, showAnswers);
			});
		});
	});
}

function showAnswers(list) {
	byId('noAnswers').hidden = list.length > 0;
	byId('answers').textContent = '';
	for(let entry of list) {
		byId('answers').appendChild(createEntry(entry));
	}
}

function createEntry(entry) {
	let li = document.createElement('li');

	let a = document.createElement('a');
	a.href = 'answer.html?id='+encodeURIComponent(entry.id);
	a.title = entry.title;
	a.addEventListener('click', (event) => {
		event.preventDefault();
		chrome.tabs.create({url: a.href});
		window.close();
	});
	let title = document.createElement('strong');
	title.dir = 'auto';
	title.textContent = entry.title;
	a.appendChild(title);
	let time = document.createElement('small');
	time.textContent = new Date(entry.time).toLocaleDateString(undefined, {dateStyle: 'medium'});
	a.appendChild(time);
	li.appendChild(a);

	let button = document.createElement('button');
	button.classList.add('delete');
	button.title = chrome.i18n.getMessage('answersDelete');
	button.setAttribute('aria-label', button.title+': '+entry.title);
	button.addEventListener('click', () => {
		chrome.runtime.sendMessage({action: 'removeAnswers', id: entry.id}, (position) => {
			li.replaceWith(createUndo(entry, position));
		});
	});
	li.appendChild(button);
	return li;
}

// Shown instead of a deleted entry until the popup is closed
function createUndo(entry, position) {
	let li = document.createElement('li');
	let span = document.createElement('span');
	span.textContent = chrome.i18n.getMessage('answersDeleted');
	li.appendChild(span);

	let button = document.createElement('button');
	button.classList.add('link');
	button.textContent = chrome.i18n.getMessage('answersUndo');
	button.addEventListener('click', () => {
		chrome.runtime.sendMessage({action: 'restoreAnswers', entry: entry, position: position});
		li.replaceWith(createEntry(entry));
	});
	li.appendChild(button);
	return li;
}
