'use strict';

// Shows a saved AI answer without connecting to Google
let id = new URLSearchParams(location.search).get('id');
chrome.runtime.sendMessage({action: 'getAnswer', id: id}, ({entry, canContinue}) => {
	let main = document.querySelector('main');
	if(entry === undefined) {
		append(main, 'p', chrome.i18n.getMessage('answersDeleted'));
		return;
	}

	document.title = entry.title;
	document.getElementById('time').textContent = new Date(entry.time).toLocaleString(undefined, {
		dateStyle: 'long',
		timeStyle: 'short',
	});
	let a = document.getElementById('open');
	a.href = entry.url;
	a.textContent = chrome.i18n.getMessage(canContinue ? 'answersContinue' : 'answersOpen');
	document.querySelector('header').hidden = false;

	for(let turn of entry.turns) {
		if(turn.question != '') {
			append(main, 'h1', turn.question);
		}
		showBlocks(main, turn.blocks);
	}
});

function showBlocks(main, blocks) {
	let group = null; // Current list or table
	for(let [type, text] of blocks) {
		let groupName = {li: 'UL', tr: 'TABLE'}[type];
		if(groupName === undefined) {
			group = null;
			append(main, type == 'h' ? 'h2' : 'p', text);
			continue;
		}
		if(group === null || group.tagName != groupName) {
			group = append(main, groupName);
		}
		if(type == 'li') {
			append(group, 'li', text);
		} else {
			let row = append(group, 'tr');
			for(let cell of text.split('\t')) {
				append(row, 'td', cell);
			}
		}
	}
}

function append(parent, name, text = '') {
	let elem = document.createElement(name);
	elem.dir = 'auto';
	elem.textContent = text;
	parent.appendChild(elem);
	return elem;
}
