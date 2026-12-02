import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorSelection } from '@codemirror/state';
import { history, isolateHistory, undo, redo } from '@codemirror/commands';
import {
	CodeEditorHistoryStore,
	restoreOrCreateCodeEditorState,
	saveCodeEditorSnapshot
} from '../dist/utils/codeEditorHistory.js';

function createTestExtensions() {
	return [history()];
}

function applyCommand(state, command) {
	let nextState = state;
	const handled = command({
		state,
		dispatch(tr) {
			nextState = tr.state;
		}
	});
	return { handled, state: nextState };
}

test('preserves undo/redo, selection and scroll across unmount/remount with the same historyKey', () => {
	const store = new CodeEditorHistoryStore(10);
	const extensions = createTestExtensions();

	const initial = restoreOrCreateCodeEditorState({
		code: 'algoritmo "teste"',
		extensions,
		historyKey: 'file:main.alg',
		store
	});
	assert.equal(initial.restored, false);

	let state = initial.state;
	state = state.update({
		changes: { from: state.doc.length, insert: '\nvar' },
		selection: EditorSelection.cursor(state.doc.length + 4),
		annotations: isolateHistory.of('full')
	}).state;
	state = state.update({
		changes: { from: state.doc.length, insert: '\ninicio' },
		selection: EditorSelection.cursor(state.doc.length + 7),
		annotations: isolateHistory.of('full')
	}).state;

	// Simulate unmount saving state and scroll position
	const saved = saveCodeEditorSnapshot(
		'file:main.alg',
		state,
		{ scrollTop: 140, scrollLeft: 12 },
		store
	);
	assert.equal(saved, true);

	// Simulate remount with the same historyKey and matching code
	const remounted = restoreOrCreateCodeEditorState({
		code: state.doc.toString(),
		extensions,
		historyKey: 'file:main.alg',
		store
	});
	assert.equal(remounted.restored, true);
	assert.equal(remounted.scrollTop, 140);
	assert.equal(remounted.scrollLeft, 12);
	assert.equal(remounted.state.selection.main.head, state.doc.length);

	const undo1 = applyCommand(remounted.state, undo);
	assert.equal(undo1.handled, true);
	assert.equal(undo1.state.doc.toString(), 'algoritmo "teste"\nvar');

	const undo2 = applyCommand(undo1.state, undo);
	assert.equal(undo2.handled, true);
	assert.equal(undo2.state.doc.toString(), 'algoritmo "teste"');

	const redo1 = applyCommand(undo2.state, redo);
	assert.equal(redo1.handled, true);
	assert.equal(redo1.state.doc.toString(), 'algoritmo "teste"\nvar');
});

test('keeps independent histories when switching dynamically between historyKeys', () => {
	const store = new CodeEditorHistoryStore(10);
	const extensions = createTestExtensions();

	// Edit tab A
	let stateA = restoreOrCreateCodeEditorState({
		code: 'let a = 1;',
		extensions,
		historyKey: 'tab:a',
		store
	}).state;
	stateA = stateA.update({
		changes: { from: 8, to: 9, insert: '42' }
	}).state;
	saveCodeEditorSnapshot('tab:a', stateA, { scrollTop: 20, scrollLeft: 0 }, store);

	// Switch to tab B and edit
	let stateB = restoreOrCreateCodeEditorState({
		code: 'let b = 2;',
		extensions,
		historyKey: 'tab:b',
		store
	}).state;
	stateB = stateB.update({
		changes: { from: 8, to: 9, insert: '99' }
	}).state;
	saveCodeEditorSnapshot('tab:b', stateB, { scrollTop: 55, scrollLeft: 4 }, store);

	// Switch back to tab A
	const restoredA = restoreOrCreateCodeEditorState({
		code: 'let a = 42;',
		extensions,
		historyKey: 'tab:a',
		store
	});
	assert.equal(restoredA.restored, true);
	assert.equal(restoredA.scrollTop, 20);
	const undoneA = applyCommand(restoredA.state, undo);
	assert.equal(undoneA.handled, true);
	assert.equal(undoneA.state.doc.toString(), 'let a = 1;');

	// Switch back to tab B
	const restoredB = restoreOrCreateCodeEditorState({
		code: 'let b = 99;',
		extensions,
		historyKey: 'tab:b',
		store
	});
	assert.equal(restoredB.restored, true);
	assert.equal(restoredB.scrollTop, 55);
	const undoneB = applyCommand(restoredB.state, undo);
	assert.equal(undoneB.handled, true);
	assert.equal(undoneB.state.doc.toString(), 'let b = 2;');
});

test('reconciles external code changes safely without breaking undo history', () => {
	const store = new CodeEditorHistoryStore(10);
	const extensions = createTestExtensions();

	let state = restoreOrCreateCodeEditorState({
		code: 'step0',
		extensions,
		historyKey: 'file:sync',
		store
	}).state;
	state = state.update({ changes: { from: 0, to: 5, insert: 'step1' } }).state;
	saveCodeEditorSnapshot('file:sync', state, undefined, store);

	// External code changed while editor was unmounted/inactive
	const reconciled = restoreOrCreateCodeEditorState({
		code: 'external-update',
		extensions,
		historyKey: 'file:sync',
		store
	});
	assert.equal(reconciled.restored, true);
	assert.equal(reconciled.state.doc.toString(), 'external-update');

	const undoneExternal = applyCommand(reconciled.state, undo);
	assert.equal(undoneExternal.handled, true);
	assert.equal(undoneExternal.state.doc.toString(), 'step1');

	const undoneOriginal = applyCommand(undoneExternal.state, undo);
	assert.equal(undoneOriginal.handled, true);
	assert.equal(undoneOriginal.state.doc.toString(), 'step0');
});

test('evicts least-recently-used entries when exceeding maxEntries', () => {
	const store = new CodeEditorHistoryStore(2);
	const extensions = createTestExtensions();

	for (const key of ['k1', 'k2']) {
		const { state } = restoreOrCreateCodeEditorState({
			code: key,
			extensions,
			historyKey: key,
			store
		});
		saveCodeEditorSnapshot(key, state, undefined, store);
	}
	assert.equal(store.size, 2);

	// Access k1 so k2 becomes the least-recently-used entry
	restoreOrCreateCodeEditorState({ code: 'k1', extensions, historyKey: 'k1', store });

	const { state: stateK3 } = restoreOrCreateCodeEditorState({
		code: 'k3',
		extensions,
		historyKey: 'k3',
		store
	});
	saveCodeEditorSnapshot('k3', stateK3, undefined, store);

	assert.equal(store.size, 2);
	assert.equal(
		restoreOrCreateCodeEditorState({ code: 'k1', extensions, historyKey: 'k1', store }).restored,
		true
	);
	assert.equal(
		restoreOrCreateCodeEditorState({ code: 'k2', extensions, historyKey: 'k2', store }).restored,
		false
	);
	assert.equal(
		restoreOrCreateCodeEditorState({ code: 'k3', extensions, historyKey: 'k3', store }).restored,
		true
	);
});

test('remains a no-op when historyKey is omitted or blank and falls back on corrupt snapshots', () => {
	const store = new CodeEditorHistoryStore(5);
	const extensions = createTestExtensions();

	const omitted = restoreOrCreateCodeEditorState({
		code: 'plain',
		extensions,
		store
	});
	assert.equal(omitted.restored, false);
	assert.equal(saveCodeEditorSnapshot(undefined, omitted.state, undefined, store), false);
	assert.equal(saveCodeEditorSnapshot('   ', omitted.state, undefined, store), false);
	assert.equal(store.size, 0);

	// Corrupt snapshot should not throw and should clear the bad entry
	store.set('broken', { stateJson: { invalid: true }, scrollTop: 10, scrollLeft: 10 });
	const recovered = restoreOrCreateCodeEditorState({
		code: 'fallback',
		extensions,
		historyKey: 'broken',
		store
	});
	assert.equal(recovered.restored, false);
	assert.equal(recovered.state.doc.toString(), 'fallback');
	assert.equal(store.size, 0);
});
