'use strict';

// Reads AI Mode chats and AI Overviews from a search page. Injected by the background script, the
// last line is the result of the injection. All selectors are independent of the page language.

// Citations, buttons, sources and the notes below an answer. Declared as "var" since the script may be
// injected into the same page multiple times.
var SKIP = 'button, [role="button"], [data-ignore-copy], [data-xid="Gd7Hsc"], script, style, svg, ' +
	'img, video, iframe';

// Returns {url, title, chat, turns: [{question, blocks: [[type, text]]}]} or null if there's no answer.
// The types are "h" (heading), "p" (paragraph), "li" (list item) and "tr" (table row, cells are
// separated by tabs).
function readAnswers() {
	let params = new URLSearchParams(location.search);
	let id = params.get('mtid');
	let isChat = params.get('udm') == '50' && id !== null;
	let turns = [];
	for(let turn of document.querySelectorAll('[data-scope-id="turn"]')) {
		let answer = turn.querySelector('[data-container-id="main-col"]');
		if(answer === null || (turn.dataset.dvzSf == 'aim') != isChat) {
			continue;
		}
		let blocks = readBlocks(answer);
		if(blocks.length > 0) {
			turns.push({
				question: (isChat && readQuestion(turn)) || (turns.length == 0 && params.get('q')) || '',
				blocks: blocks,
			});
		}
		if(!isChat) {
			// There may be further overviews for related questions
			break;
		}
	}
	if(turns.length == 0) {
		return null;
	}

	// Only keep the parameters that are required to open the page again
	let url = new URL(location.origin+location.pathname);
	for(let name of ['q', 'udm', 'mtid', 'mstk', 'csuir']) {
		if(params.has(name)) {
			url.searchParams.set(name, params.get(name));
		}
	}
	return {
		id: isChat ? id : url.href,
		url: url.href,
		title: turns[0].question || document.title,
		chat: isChat,
		turns: turns,
	};
}

function readQuestion(turn) {
	// Chat that was opened again: Hidden heading ("You said: ...") followed by the question
	let heading = turn.querySelector('h2');
	if(heading !== null) {
		let title = heading.textContent.trim();
		for(let span of turn.querySelectorAll('span')) {
			let text = span.textContent.trim();
			if(text != '' && title.endsWith(text)) {
				return text;
			}
		}
	}

	// New question: Last heading before the answer
	let question = '';
	for(let elem of document.querySelectorAll('[data-xid="aim-mars-turn-root"] [role="heading"][aria-level="2"]')) {
		if(elem.compareDocumentPosition(turn) & Node.DOCUMENT_POSITION_FOLLOWING) {
			question = elem.textContent.trim();
		}
	}
	return question;
}

function readBlocks(root) {
	let blocks = [];
	let type = 'p';
	let text = '';
	let flush = () => {
		text = text.replace(/[^\S\t]+/g, ' ').replace(/ ?\t ?/g, '\t').replace(/^ +|[ \t]+$/g, '');
		if(text != '') {
			blocks.push([type, text]);
			type = 'p';
		}
		text = '';
	};
	let read = (node) => {
		for(let child of node.childNodes) {
			if(child.nodeType == Node.TEXT_NODE) {
				text += child.data.replace(/\s+/g, ' ');
			}
			if(child.nodeType != Node.ELEMENT_NODE || child.matches(SKIP)) {
				continue;
			}
			let style = getComputedStyle(child);
			if(style.display == 'none' || (style.position == 'absolute' && parseFloat(style.width) <= 1)) {
				// Only visible for screen readers
				continue;
			}
			if(child.tagName == 'BR') {
				text += ' ';
			} else if(['TD', 'TH'].includes(child.tagName)) {
				let row = text;
				text = '';
				read(child);
				text = row+text.trim()+'\t';
			} else if(/^(inline|contents|none)/.test(style.display)) {
				read(child);
			} else if(text.includes('\t') || child.closest('td, th') !== null) {
				// Keep the content of a cell together
				read(child);
				text += ' ';
			} else {
				flush();
				if(child.matches('h1, h2, h3, h4, h5, h6, [role="heading"]')) {
					type = 'h';
				} else if(child.tagName == 'LI') {
					type = 'li';
				} else if(child.tagName == 'TR') {
					type = 'tr';
				}
				read(child);
				flush();
				type = 'p';
			}
		}
	};
	read(root);
	flush();
	return blocks;
}

// Send chats to the background script whenever they change
function watchChat() {
	if(window.searchonymousTimer !== undefined) {
		return;
	}
	window.searchonymousTimer = null;
	let last = '';
	let send = () => {
		window.searchonymousTimer = null;
		if(!location.search.includes('mtid=')) {
			return; // No chat
		}
		let answers = readAnswers();
		if(answers === null || !answers.chat || JSON.stringify(answers) == last) {
			return;
		}
		last = JSON.stringify(answers);
		chrome.runtime.sendMessage({action: 'chatChanged', answers: answers});
	};
	let schedule = () => {
		if(window.searchonymousTimer === null) {
			window.searchonymousTimer = setTimeout(send, 2000);
		}
	};
	new MutationObserver(schedule).observe(document.documentElement, {
		childList: true,
		characterData: true,
		subtree: true,
	});
	schedule();
}

readAnswers();
