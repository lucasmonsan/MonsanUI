import { EditorState, type Extension } from '@codemirror/state';
import { historyField } from '@codemirror/commands';

export const DEFAULT_CODE_EDITOR_HISTORY_LIMIT = 50;

export interface SavedCodeEditorSnapshot {
	stateJson: Record<string, unknown>;
	scrollTop: number;
	scrollLeft: number;
}

export interface RestoreCodeEditorStateOptions {
	code: string;
	extensions: Extension[];
	historyKey?: string;
	store?: CodeEditorHistoryStore;
}

export interface RestoredCodeEditorState {
	state: EditorState;
	scrollTop: number;
	scrollLeft: number;
	restored: boolean;
}

/**
 * In-memory LRU store for serialized CodeMirror editor states keyed by document/tab identifier.
 */
export class CodeEditorHistoryStore {
	private readonly entries = new Map<string, SavedCodeEditorSnapshot>();
	private readonly maxEntries: number;

	constructor(maxEntries = DEFAULT_CODE_EDITOR_HISTORY_LIMIT) {
		this.maxEntries = Math.max(1, Math.floor(maxEntries));
	}

	get size(): number {
		return this.entries.size;
	}

	get(key: string): SavedCodeEditorSnapshot | undefined {
		const existing = this.entries.get(key);
		if (!existing) return undefined;

		// Refresh LRU recency on read
		this.entries.delete(key);
		this.entries.set(key, existing);
		return existing;
	}

	set(key: string, snapshot: SavedCodeEditorSnapshot): void {
		if (this.entries.has(key)) {
			this.entries.delete(key);
		}
		this.entries.set(key, snapshot);

		while (this.entries.size > this.maxEntries) {
			const oldestKey = this.entries.keys().next().value;
			if (oldestKey === undefined) break;
			this.entries.delete(oldestKey);
		}
	}

	delete(key: string): boolean {
		return this.entries.delete(key);
	}

	clear(): void {
		this.entries.clear();
	}
}

export const codeEditorHistoryStore = new CodeEditorHistoryStore();

export function normalizeHistoryKey(historyKey?: string): string | null {
	if (typeof historyKey !== 'string') return null;
	const trimmed = historyKey.trim();
	return trimmed.length > 0 ? trimmed : null;
}

export function serializeCodeEditorState(
	state: EditorState,
	scroll?: { scrollTop?: number; scrollLeft?: number }
): SavedCodeEditorSnapshot {
	const stateJson = state.toJSON({ history: historyField }) as Record<string, unknown>;
	return {
		stateJson,
		scrollTop: scroll?.scrollTop ?? 0,
		scrollLeft: scroll?.scrollLeft ?? 0
	};
}

export function saveCodeEditorSnapshot(
	historyKey: string | undefined,
	state: EditorState,
	scroll?: { scrollTop?: number; scrollLeft?: number },
	store: CodeEditorHistoryStore = codeEditorHistoryStore
): boolean {
	const key = normalizeHistoryKey(historyKey);
	if (!key) return false;
	store.set(key, serializeCodeEditorState(state, scroll));
	return true;
}

export function restoreOrCreateCodeEditorState(
	options: RestoreCodeEditorStateOptions
): RestoredCodeEditorState {
	const key = normalizeHistoryKey(options.historyKey);
	if (!key) {
		return {
			state: EditorState.create({
				doc: options.code,
				extensions: options.extensions
			}),
			scrollTop: 0,
			scrollLeft: 0,
			restored: false
		};
	}

	const store = options.store ?? codeEditorHistoryStore;
	const saved = store.get(key);
	if (!saved) {
		return {
			state: EditorState.create({
				doc: options.code,
				extensions: options.extensions
			}),
			scrollTop: 0,
			scrollLeft: 0,
			restored: false
		};
	}

	try {
		const restoredState = EditorState.fromJSON(
			saved.stateJson,
			{ extensions: options.extensions },
			{ history: historyField }
		);

		if (restoredState.doc.toString() === options.code) {
			return {
				state: restoredState,
				scrollTop: saved.scrollTop,
				scrollLeft: saved.scrollLeft,
				restored: true
			};
		}

		const reconciledState = restoredState.update({
			changes: {
				from: 0,
				to: restoredState.doc.length,
				insert: options.code
			}
		}).state;

		return {
			state: reconciledState,
			scrollTop: saved.scrollTop,
			scrollLeft: saved.scrollLeft,
			restored: true
		};
	} catch {
		store.delete(key);
		return {
			state: EditorState.create({
				doc: options.code,
				extensions: options.extensions
			}),
			scrollTop: 0,
			scrollLeft: 0,
			restored: false
		};
	}
}
