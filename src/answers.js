'use strict';

// AI answers that are saved on this computer. Every entry has the format of readAnswers() in page.js
// and the time of the last change.
class SavedAnswers {
	constructor() {
		this.list = [];
		this.failed = false; // Whether the stored answers couldn't be read
	}

	load(callback) {
		chrome.storage.local.get('savedAnswers', (items) => {
			this.failed = !items;
			this.list = items && items.savedAnswers || [];
			callback();
		});
	}

	save() {
		if(!this.failed) {
			chrome.storage.local.set({savedAnswers: this.list});
		}
	}

	get(id) {
		return this.list.find((entry) => entry.id === id);
	}

	// Add an entry or update the existing one. The latest entry comes first.
	update(answers, now = Date.now()) {
		let old = this.get(answers.id);
		let entry = Object.assign({}, answers, {time: now});
		if(old !== undefined) {
			entry.title = old.title;
			entry.turns = mergeTurns(old.turns, answers.turns);
			if(JSON.stringify(entry.turns) == JSON.stringify(old.turns)) {
				// Just opened again. The address may have changed.
				old.url = answers.url;
				old.session = answers.session;
				this.save();
				return;
			}
		}
		this.remove(answers.id);
		this.list.unshift(entry);
		this.save();
	}

	// Returns the position of the removed entry
	remove(id) {
		let i = this.list.findIndex((entry) => entry.id === id);
		if(i != -1) {
			this.list.splice(i, 1);
			this.save();
		}
		return i;
	}

	clear() {
		this.list = [];
		this.failed = false;
		this.save();
	}

	// Undo removal
	restore(entry, position) {
		if(this.get(entry.id) === undefined) {
			this.list.splice(position, 0, entry);
			this.save();
		}
	}
}

// Google may only load the last questions of a long chat. Find out where they belong, so that the
// previous questions are not lost.
function mergeTurns(oldTurns, newTurns) {
	let start = -1; // Position of the first new question
	for(let i = 0; i < oldTurns.length; i++) {
		if(!isSameTurn(oldTurns[i], newTurns[0])) {
			continue;
		}
		start = i;
		if(newTurns.every((turn, j) => i+j >= oldTurns.length || isSameTurn(oldTurns[i+j], turn))) {
			// Don't lose questions that are not loaded yet
			return i+newTurns.length < oldTurns.length ? oldTurns :
				oldTurns.slice(0, i).concat(newTurns);
		}
	}

	// A question was changed or the chat went on elsewhere
	return oldTurns.slice(0, start == -1 ? oldTurns.length : start).concat(newTurns);
}

function isSameTurn(a, b) {
	if(a.question != '' || b.question != '') {
		return a.question == b.question;
	}

	// The question couldn't be read. The answer may not be complete yet.
	let [textA, textB] = [a, b].map((turn) => turn.blocks[0][1]);
	return textA.startsWith(textB) || textB.startsWith(textA);
}

// Make functions available for tests
if(typeof(module) !== 'undefined') {
	module.exports.SavedAnswers = SavedAnswers;
	module.exports.mergeTurns = mergeTurns;
}
