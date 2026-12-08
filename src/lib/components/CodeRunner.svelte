<script lang="ts">
	import { tick, onMount, onDestroy, untrack } from 'svelte';
	import type { Snippet } from 'svelte';
	import CodeEditor from './CodeEditor.svelte';
	import Button from './Button.svelte';
	import IconButton from './IconButton.svelte';
	import Panel from './Panel.svelte';
	import Stack from './Stack.svelte';
	import Inline from './Inline.svelte';
	import Alert from './Alert.svelte';
	import Dialog from './Dialog.svelte';
	import Text from './Text.svelte';
	import RotateCwIcon from './icons/RotateCw.svelte';
	import TriangleAlertIcon from './icons/TriangleAlert.svelte';
	import PlayIcon from './icons/Play.svelte';
	import SaveIcon from './icons/Save.svelte';
	import SkipForwardIcon from './icons/SkipForward.svelte';
	import TerminalIcon from './icons/Terminal.svelte';
	import XIcon from './icons/X.svelte';
	import SettingsIcon from './icons/Settings.svelte';
	import CheckIcon from './icons/Check.svelte';
	import CornersOutIcon from './icons/CornersOut.svelte';
	import DesktopIcon from './icons/Desktop.svelte';
	import DeviceMobileIcon from './icons/DeviceMobile.svelte';
	import GripVerticalIcon from './icons/GripVertical.svelte';
	import ArrowLeftIcon from './icons/ArrowLeft.svelte';
	import ArrowRightIcon from './icons/ArrowRight.svelte';
	import Range from './Range.svelte';
	import QuickActions from './QuickActions.svelte';
	import MenuItem from './MenuItem.svelte';
	import { i18n } from '../utils/i18n.svelte.js';
	import {
		Lexer,
		Parser,
		Interpreter,
		SemanticValidator,
		checkIndentation
	} from '../utils/portugol/interpreter.js';
	import { JavaScriptRunnerSession } from '../utils/javascript/runner.js';
	import { buildHtmlPreview } from '../utils/htmlPreview.js';

	export interface CodeRunnerPreviewState {
		html: string;
		visible: boolean;
		hasHtmlPreview: boolean;
	}

	export interface CodeRunnerProps {
		code?: string;
		historyKey?: string;
		previewCode?: string;
		language?: 'portugol' | 'javascript' | 'html' | 'css';
		disabled?: boolean;
		externalResults?: boolean;
		/** Target container for left-side floating results portal. Must use non-static positioning (e.g. position: relative). */
		resultsPortalTarget?: HTMLElement | null;
		resultsSide?: 'left' | 'right';
		onToggleResultsSide?: () => void;
		onOutputsChange?: (outputs: string[]) => void;
		onPreviewChange?: (preview: CodeRunnerPreviewState) => void;
		onSuccess?: () => void;
		onFailure?: (error: string) => void;
		onsave?: (isShortcut?: boolean) => void;
		floatingActions?: Snippet;
		userId?: string;
		fileName?: string;
		height?: string;
		fill?: boolean;
		defaultFocusMode?: boolean;
		showSaveButton?: boolean;
	}

	let {
		code = $bindable(
			`algoritmo "sem nome"
var

inicio

fimalgoritmo`
		),
		historyKey,
		previewCode,
		language = 'portugol',
		disabled = false,
		externalResults = false,
		resultsPortalTarget = null,
		resultsSide = 'right',
		onToggleResultsSide,
		onOutputsChange,
		onPreviewChange,
		onSuccess,
		onFailure,
		onsave,
		floatingActions,
		userId,
		fileName,
		height = '100%',
		fill = false,
		defaultFocusMode = true,
		showSaveButton = true
	}: CodeRunnerProps = $props();

	let activeLine = $state(0);
	let errorLine = $state(0);
	let strictIndent = $state(false);
	let autoCloseBrackets = $state(true);
	let autoCloseQuotes = $state(true);
	let lineWrapping = $state(true);
	let htmlLivePreview = $state(true);
	let isRunning = $state(false);
	let isPaused = $state(false);
	let isStepMode = $state(false);
	let variables = $state<Record<string, { value: unknown; type: string }>>({});
	let outputs = $state<string[]>([]);
	let errorMsg = $state('');
	let fullErrorMsg = $state('');
	let errorDetailsOpen = $state(false);
	let errorSourceCode = $state('');
	let hasRun = $state(false);

	// Zoom and Font Size State
	let fontSize = $state(14);
	let isFocusMode = $state(false);
	let floatingWidth = $state(320);
	let isFloatingDragging = $state(false);
	let isLoaded = $state(false);

	// Expanded HTML Preview State
	let isExpandedPreview = $state(false);
	let previewDevice = $state<'desktop' | 'mobile'>('desktop');
	let isDockDragging = $state(false);
	let dockOffset = $state<{ x: number; y: number } | null>(null);
	let dockEl = $state<HTMLElement | null>(null);
	let expandedDialogEl = $state<HTMLDialogElement | null>(null);
	let dragStartMouse = { x: 0, y: 0 };
	let dragStartDock = { x: 0, y: 0 };

	$effect(() => {
		if (isExpandedPreview) {
			if (expandedDialogEl && !expandedDialogEl.open) {
				expandedDialogEl.showModal();
			}
		} else if (expandedDialogEl && expandedDialogEl.open) {
			expandedDialogEl.close();
		}
	});

	const dockStyle = $derived(
		dockOffset
			? `left: ${dockOffset.x}px; top: ${dockOffset.y}px; bottom: auto; transform: none;`
			: 'bottom: 1.5rem; left: 50%; transform: translateX(-50%);'
	);

	function startDockDrag(e: MouseEvent) {
		if (e.button !== 0) return;
		const target = e.target as HTMLElement | null;
		if (target?.closest('button')) return;
		if (!dockEl) return;

		e.preventDefault();
		const rect = dockEl.getBoundingClientRect();
		dragStartMouse = { x: e.clientX, y: e.clientY };
		dragStartDock = { x: rect.left, y: rect.top };
		isDockDragging = true;

		window.addEventListener('mousemove', handleDockDragMove);
		window.addEventListener('mouseup', stopDockDrag);
	}

	function handleDockDragMove(e: MouseEvent) {
		if (!isDockDragging) return;
		if (e.buttons === 0) {
			stopDockDrag();
			return;
		}
		if (!dockEl) return;
		const rect = dockEl.getBoundingClientRect();
		const newX = dragStartDock.x + (e.clientX - dragStartMouse.x);
		const newY = dragStartDock.y + (e.clientY - dragStartMouse.y);
		const clampedX = Math.max(8, Math.min(window.innerWidth - rect.width - 8, newX));
		const clampedY = Math.max(8, Math.min(window.innerHeight - rect.height - 8, newY));
		dockOffset = { x: clampedX, y: clampedY };
	}

	function stopDockDrag() {
		if (!isDockDragging) return;
		isDockDragging = false;
		window.removeEventListener('mousemove', handleDockDragMove);
		window.removeEventListener('mouseup', stopDockDrag);
	}

	function closeExpandedPreview() {
		isExpandedPreview = false;
		dockOffset = null;
		stopDockDrag();
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (isExpandedPreview && e.key === 'Escape') {
			e.preventDefault();
			closeExpandedPreview();
		}
	}

	const jsSession = new JavaScriptRunnerSession();

	function startFloatingResize(e: MouseEvent) {
		e.preventDefault();
		isFloatingDragging = true;
		window.addEventListener('mousemove', handleFloatingResize);
		window.addEventListener('mouseup', stopFloatingResize);
	}

	function handleFloatingResize(e: MouseEvent) {
		if (!isFloatingDragging) return;
		if (e.buttons === 0) {
			stopFloatingResize();
			return;
		}
		const runnerEl = document.querySelector('.portugol-runner');
		if (runnerEl) {
			const rect = runnerEl.getBoundingClientRect();
			const newWidth = rect.right - e.clientX - 8;
			floatingWidth = Math.max(220, Math.min(newWidth, rect.width * 0.9));
		}
	}

	function stopFloatingResize() {
		if (!isFloatingDragging) return;
		isFloatingDragging = false;
		window.removeEventListener('mousemove', handleFloatingResize);
		window.removeEventListener('mouseup', stopFloatingResize);
	}

	function stopAllDragging() {
		stopFloatingResize();
		stopDockDrag();
		isDragging = false;
		isHorizontalDragging = false;
	}

	const focusModeKey = $derived(
		userId ? 'monsan-portugol-focus-mode:' + userId : 'monsan-portugol-focus-mode:anonymous'
	);

	const storageKey = $derived(
		userId ? 'monsan-portugol-font-size:' + userId : 'monsan-portugol-font-size:anonymous'
	);

	const floatingWidthKey = $derived(
		userId ? 'monsan-portugol-floating-width:' + userId : 'monsan-portugol-floating-width:anonymous'
	);

	const strictIndentKey = $derived(
		userId ? 'monsan-portugol-strict-indent:' + userId : 'monsan-portugol-strict-indent:anonymous'
	);
	const autoCloseBracketsKey = $derived(
		userId
			? 'monsan-portugol-auto-close-brackets:' + userId
			: 'monsan-portugol-auto-close-brackets:anonymous'
	);
	const autoCloseQuotesKey = $derived(
		userId
			? 'monsan-portugol-auto-close-quotes:' + userId
			: 'monsan-portugol-auto-close-quotes:anonymous'
	);
	const lineWrappingKey = $derived(
		userId ? 'monsan-portugol-line-wrapping:' + userId : 'monsan-portugol-line-wrapping:anonymous'
	);
	const htmlLivePreviewKey = $derived(
		userId ? 'monsan-html-live-preview:' + userId : 'monsan-html-live-preview:anonymous'
	);

	$effect(() => {
		if (isLoaded) {
			localStorage.setItem(strictIndentKey, strictIndent.toString());
		}
	});

	$effect(() => {
		if (isLoaded) {
			localStorage.setItem(autoCloseBracketsKey, autoCloseBrackets.toString());
		}
	});

	$effect(() => {
		if (isLoaded) {
			localStorage.setItem(autoCloseQuotesKey, autoCloseQuotes.toString());
		}
	});

	$effect(() => {
		if (isLoaded) {
			localStorage.setItem(lineWrappingKey, lineWrapping.toString());
		}
	});

	$effect(() => {
		if (isLoaded) {
			localStorage.setItem(htmlLivePreviewKey, htmlLivePreview.toString());
		}
	});

	$effect(() => {
		if (isLoaded) {
			localStorage.setItem(storageKey, fontSize.toString());
		}
	});

	$effect(() => {
		if (isLoaded) {
			localStorage.setItem(focusModeKey, isFocusMode.toString());
		}
	});

	$effect(() => {
		if (isLoaded) {
			localStorage.setItem(floatingWidthKey, floatingWidth.toString());
		}
	});

	onMount(() => {
		if (window.innerWidth <= 560) {
			isFocusMode = true;
		} else {
			const savedFocus = localStorage.getItem(focusModeKey);
			if (savedFocus !== null) {
				isFocusMode = savedFocus === 'true';
			} else {
				isFocusMode = defaultFocusMode;
			}
		}

		const savedWidth = localStorage.getItem(floatingWidthKey);
		if (savedWidth) {
			const parsed = parseInt(savedWidth, 10);
			if (!isNaN(parsed) && parsed >= 220) {
				floatingWidth = parsed;
			}
		}

		const savedFont = localStorage.getItem(storageKey);
		if (savedFont) {
			const parsed = parseInt(savedFont, 10);
			if (!isNaN(parsed) && parsed >= 10 && parsed <= 32) {
				fontSize = parsed;
			}
		}

		const savedStrict = localStorage.getItem(strictIndentKey);
		if (savedStrict !== null) {
			strictIndent = savedStrict === 'true';
		}

		const savedBrackets = localStorage.getItem(autoCloseBracketsKey);
		if (savedBrackets !== null) {
			autoCloseBrackets = savedBrackets !== 'false';
		}

		const savedQuotes = localStorage.getItem(autoCloseQuotesKey);
		if (savedQuotes !== null) {
			autoCloseQuotes = savedQuotes !== 'false';
		}

		const savedWrapping = localStorage.getItem(lineWrappingKey);
		if (savedWrapping !== null) {
			lineWrapping = savedWrapping !== 'false';
		}

		const savedLivePreview = localStorage.getItem(htmlLivePreviewKey);
		if (savedLivePreview !== null) {
			htmlLivePreview = savedLivePreview !== 'false';
		}

		isLoaded = true;
		function handleKeyDown(e: KeyboardEvent) {
			if (language !== 'css' && e.key === 'F8') {
				e.preventDefault();
				handleStep();
				return;
			}
			if ((language !== 'css' || hasHtmlPreview) && e.key === 'F9') {
				e.preventDefault();
				if (isRunning) handleStop();
				else startExecution(false);
				return;
			}

			const isCtrlOrCmd = e.ctrlKey || e.metaKey;
			if (!isCtrlOrCmd) return;

			if (e.key === '=' || e.key === '+') {
				e.preventDefault();
				fontSize = Math.min(32, fontSize + 2);
				localStorage.setItem(storageKey, fontSize.toString());
			} else if (e.key === '-') {
				e.preventDefault();
				fontSize = Math.max(10, fontSize - 2);
				localStorage.setItem(storageKey, fontSize.toString());
			} else if (e.key === '0') {
				e.preventDefault();
				fontSize = 14;
				localStorage.setItem(storageKey, '14');
			}
		}

		window.addEventListener('keydown', handleKeyDown);
		return () => {
			window.removeEventListener('keydown', handleKeyDown);
		};
	});

	onDestroy(() => {
		if (expandedDialogEl && expandedDialogEl.open) {
			expandedDialogEl.close();
		}
		stopDockDrag();
		jsSession.stop();
		clearScheduledRun();
	});

	let pendingInputVar = $state<string | null>(null);
	let pendingPromptResolver = $state<((value: string) => void) | null>(null);
	let currentInputValue = $state('');
	let terminalInputElement = $state<HTMLInputElement | null>(null);

	function isWebPreviewContext(
		lang: CodeRunnerProps['language'],
		preview: string | undefined
	): boolean {
		return lang === 'html' || (lang === 'css' && preview !== undefined);
	}

	let resultsVisible = $state(untrack(() => !isWebPreviewContext(language, previewCode)));
	let showLineNumbers = $state(true);

	let editorWidthPercent = $state(60);
	let isDragging = $state(false);

	let consoleHeightPercent = $state(50);
	let isHorizontalDragging = $state(false);

	function startHorizontalResize(e: MouseEvent) {
		e.preventDefault();
		if (window.matchMedia('(max-width: 900px)').matches) return;

		const sidebarElement = (e.currentTarget as HTMLElement).parentElement;
		if (!sidebarElement) return;

		isHorizontalDragging = true;
		const startY = e.clientY;
		const rect = sidebarElement.getBoundingClientRect();
		const totalHeight = rect.height;
		const initialPercent = consoleHeightPercent;

		function onMouseMove(moveEvent: MouseEvent) {
			if (moveEvent.buttons === 0) {
				onMouseUp();
				return;
			}
			const deltaY = moveEvent.clientY - startY;
			const deltaPercent = (deltaY / totalHeight) * 100;
			consoleHeightPercent = Math.min(Math.max(initialPercent + deltaPercent, 20), 80);
		}

		function onMouseUp() {
			isHorizontalDragging = false;
			window.removeEventListener('mousemove', onMouseMove);
			window.removeEventListener('mouseup', onMouseUp);
		}

		window.addEventListener('mousemove', onMouseMove);
		window.addEventListener('mouseup', onMouseUp);
	}

	function startResize(e: MouseEvent) {
		e.preventDefault();
		if (window.matchMedia('(max-width: 900px)').matches) return;

		const gridElement = (e.currentTarget as HTMLElement).parentElement;
		if (!gridElement) return;

		isDragging = true;
		const startX = e.clientX;
		const rect = gridElement.getBoundingClientRect();
		const totalWidth = rect.width;
		const initialPercent = editorWidthPercent;

		function onMouseMove(moveEvent: MouseEvent) {
			if (moveEvent.buttons === 0) {
				onMouseUp();
				return;
			}
			const deltaX = moveEvent.clientX - startX;
			const deltaPercent = (deltaX / totalWidth) * 100;
			editorWidthPercent = Math.min(Math.max(initialPercent + deltaPercent, 20), 80);
		}

		function onMouseUp() {
			isDragging = false;
			window.removeEventListener('mousemove', onMouseMove);
			window.removeEventListener('mouseup', onMouseUp);
		}

		window.addEventListener('mousemove', onMouseMove);
		window.addEventListener('mouseup', onMouseUp);
	}

	let interpreter: Interpreter | null = null;
	let generator: Generator<unknown, unknown, unknown> | null = null;
	let stopRequested = false;
	let scheduledRun: ReturnType<typeof setTimeout> | null = null;
	const executionChunkSize = 500;
	let hasHtmlPreview = $derived(isWebPreviewContext(language, previewCode));
	let resultsPanelVisible = $derived(resultsVisible && (isRunning || hasRun || hasHtmlPreview));
	let isPortalLeft = $derived(
		resultsSide === 'left' && Boolean(resultsPortalTarget) && resultsPanelVisible
	);
	let sidebarHidden = $derived(
		!resultsPanelVisible || isFocusMode || externalResults || isPortalLeft
	);
	let sidebarRows = $derived(
		language === 'javascript' || hasHtmlPreview
			? '100% 0px 0px'
			: `${consoleHeightPercent}% 12px calc(${100 - consoleHeightPercent}% - 12px)`
	);

	function portalTargetAction(node: HTMLElement, target: HTMLElement | null | undefined) {
		let marker: Comment | null = null;

		function move(nextTarget: HTMLElement | null | undefined) {
			if (nextTarget) {
				if (!marker) {
					marker = document.createComment('coderunner-results-portal');
					node.parentNode?.insertBefore(marker, node);
				}
				if (node.parentNode !== nextTarget) {
					nextTarget.appendChild(node);
				}
			} else if (marker && marker.parentNode && node.parentNode !== marker.parentNode) {
				marker.parentNode.insertBefore(node, marker);
			}
		}

		move(target);
		return {
			update(nextTarget: HTMLElement | null | undefined) {
				move(nextTarget);
			},
			destroy() {
				if (marker && marker.parentNode && node.parentNode !== marker.parentNode) {
					marker.parentNode.insertBefore(node, marker);
				}
				marker?.remove();
				marker = null;
			}
		};
	}

	let htmlPreviewCode = $state('');
	let htmlActiveTab = $state<'preview' | 'console'>('preview');
	let lastRenderedFileName = '';

	function renderHtmlPreview(openResults = true) {
		hasRun = true;
		if (openResults) {
			resultsVisible = true;
		}
		outputs = [];
		onOutputsChange?.(outputs);
		const nonce =
			typeof document !== 'undefined'
				? (document.querySelector('script[nonce]') as HTMLScriptElement | null)?.nonce
				: undefined;
		htmlPreviewCode = buildHtmlPreview(previewCode ?? code, nonce);
	}

	$effect(() => {
		if (typeof window === 'undefined') return;

		const handleMessage = (e: MessageEvent) => {
			if (!e.data || typeof e.data.type !== 'string' || !e.data.type.startsWith('crocode_html_'))
				return;
			if (e.data.type === 'crocode_html_output') {
				outputs = [...outputs, e.data.text + '\n'];
				onOutputsChange?.(outputs);
			} else if (e.data.type === 'crocode_html_warn') {
				outputs = [...outputs, '[AVISO] ' + e.data.text + '\n'];
				onOutputsChange?.(outputs);
			} else if (e.data.type === 'crocode_html_error') {
				outputs = [...outputs, '[ERRO] ' + e.data.text + '\n'];
				onOutputsChange?.(outputs);
			}
		};

		window.addEventListener('message', handleMessage);
		return () => {
			window.removeEventListener('message', handleMessage);
		};
	});

	$effect(() => {
		onPreviewChange?.({
			html: htmlPreviewCode,
			visible: resultsPanelVisible,
			hasHtmlPreview
		});
	});

	let htmlDebounceTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		if (hasHtmlPreview) {
			const targetCode = previewCode !== undefined ? previewCode : code;
			if (fileName !== lastRenderedFileName) {
				lastRenderedFileName = fileName || '';
				renderHtmlPreview(false);
			} else if (targetCode && htmlLivePreview) {
				if (htmlDebounceTimer) clearTimeout(htmlDebounceTimer);
				htmlDebounceTimer = setTimeout(() => {
					renderHtmlPreview(false);
				}, 350);
			}
		} else {
			lastRenderedFileName = '';
			htmlPreviewCode = '';
			if (language === 'css') {
				hasRun = false;
			}
		}
		return () => {
			if (htmlDebounceTimer) clearTimeout(htmlDebounceTimer);
		};
	});

	let prevHasHtmlPreview = $state<boolean | undefined>(undefined);
	$effect(() => {
		if (prevHasHtmlPreview !== undefined && prevHasHtmlPreview !== hasHtmlPreview) {
			if (hasHtmlPreview) {
				resultsVisible = false;
			} else {
				hasRun = false;
				resultsVisible = false;
			}
		}
		prevHasHtmlPreview = hasHtmlPreview;
	});

	$effect(() => {
		if (pendingInputVar) {
			void tick().then(() => terminalInputElement?.focus());
		}
	});

	$effect(() => {
		if (errorMsg && code !== errorSourceCode) {
			errorMsg = '';
			errorLine = 0;
		}
	});

	function setExecutionError(error: unknown) {
		const rawMessage = error instanceof Error ? error.message : String(error);
		const message = formatExecutionError(rawMessage);
		const maxMessageLength = 64;
		errorMsg =
			message.length > maxMessageLength
				? `${message.slice(0, maxMessageLength).trimEnd()}…`
				: message || i18n.t('portugolRunner.executionError');
		fullErrorMsg = message || i18n.t('portugolRunner.executionError');
		errorSourceCode = code;
		const lineMatch = rawMessage.match(/(?:linha|line)\s+(\d+)/i);
		errorLine = lineMatch ? parseInt(lineMatch[1], 10) : 0;
		onFailure?.(errorMsg);
	}

	function formatExecutionError(value: string): string {
		const message = value.replace(/\s+/g, ' ').trim();
		const position = message.match(/linha\s+(\d+)(?:,\s*coluna\s+(\d+))?/i);
		const text = message
			.replace(
				/^erro\s+(?:léxico|de sintaxe|em tempo de execução)\s*:?(?:\s+na)?\s+linha\s+\d+(?:,\s*coluna\s+\d+)?\s*:\s*/i,
				''
			)
			.replace(/^erro\s+na\s+linha\s+\d+(?:,\s*coluna\s+\d+)?\s*:\s*/i, '')
			.replace(/^linha\s+\d+(?:,\s*coluna\s+\d+)?\s*:\s*/i, '')
			.trim();
		if (!position) return text || message;
		const prefix = position[2]
			? `Linha ${position[1]}, coluna ${position[2]}: `
			: `Linha ${position[1]}: `;
		return `${prefix}${text || message}`;
	}

	function clearScheduledRun() {
		if (scheduledRun) {
			clearTimeout(scheduledRun);
			scheduledRun = null;
		}
	}

	function scheduleRunNext() {
		clearScheduledRun();
		scheduledRun = setTimeout(() => {
			scheduledRun = null;
			runNext();
		}, 0);
	}

	function finishStoppedExecution() {
		clearScheduledRun();
		isRunning = false;
		isStepMode = false;
		isPaused = false;
		pendingInputVar = null;
		currentInputValue = '';
		activeLine = 0;
		stopRequested = false;
		interpreter = null;
		generator = null;
	}

	function prepareConsoleForExecution() {
		resultsVisible = true;
	}

	function startExecution(step = false) {
		hasRun = true;
		clearScheduledRun();
		prepareConsoleForExecution();
		errorMsg = '';
		errorSourceCode = '';
		errorLine = 0;
		outputs = [];
		variables = {};
		activeLine = 0;
		pendingInputVar = null;
		isStepMode = step;
		stopRequested = false;

		if (hasHtmlPreview) {
			isRunning = false;
			isPaused = false;
			renderHtmlPreview(true);
			onSuccess?.();
			return;
		}

		if (language === 'javascript') {
			isRunning = true;
			isPaused = false;
			pendingPromptResolver = null;

			void jsSession.run(code, {
				timeoutMs: 5000,
				isStepMode: step,
				onOutput: (text) => {
					outputs = [...outputs, text + '\n'];
					onOutputsChange?.(outputs);
				},
				onClear: () => {
					outputs = [];
					onOutputsChange?.(outputs);
				},
				onPrompt: (message, reply) => {
					if (message) {
						outputs = [...outputs, message];
						onOutputsChange?.(outputs);
					}
					pendingInputVar = 'prompt';
					pendingPromptResolver = reply;
				},
				onStep: (line, vars) => {
					activeLine = line;
					variables = vars;
					isPaused = true;
				},
				onVariables: (vars) => {
					variables = vars;
				},
				onSuccess: () => {
					isRunning = false;
					isPaused = false;
					activeLine = 0;
					pendingPromptResolver = null;
					onSuccess?.();
				},
				onError: (err) => {
					isRunning = false;
					isPaused = false;
					activeLine = 0;
					pendingPromptResolver = null;
					errorMsg = err.message;
					fullErrorMsg = err.message;
					errorLine = err.line || 0;
					errorSourceCode = code;
					onFailure?.(errorMsg);
				}
			});
			return;
		}

		if (strictIndent) {
			const indentResult = checkIndentation(code);
			if (!indentResult.ok) {
				errorMsg = indentResult.errorMsg || i18n.t('portugolRunner.indentationError');
				errorLine = indentResult.line || 0;
				errorSourceCode = code;
				onFailure?.(errorMsg);
				return;
			}
		}

		try {
			const lexer = new Lexer(code);
			const tokens = lexer.tokenize();
			const parser = new Parser(tokens);
			const ast = parser.parse();

			const validator = new SemanticValidator();
			validator.validate(ast);

			interpreter = new Interpreter(true);
			generator = interpreter.run(ast);
			isRunning = true;
			isPaused = false;

			runNext();
		} catch (error: unknown) {
			setExecutionError(error);
			isRunning = false;
			isStepMode = false;
			isPaused = false;
		}
	}

	function runNext(inputValue?: string) {
		if (!generator) return;
		if (stopRequested) {
			finishStoppedExecution();
			return;
		}

		try {
			let result = generator.next(inputValue);
			let chunkSteps = 0;

			while (!result.done) {
				if (stopRequested) {
					finishStoppedExecution();
					return;
				}

				const val = result.value as {
					type: string;
					value?: string;
					variable?: string;
					line?: number;
					variables?: Record<string, { value: unknown; type: string }>;
				} | null;
				if (val && val.type === 'step') {
					activeLine = val.line || 0;
					variables = val.variables || {};

					if (isStepMode) {
						isPaused = true;
						return;
					}
				} else if (val && val.type === 'write') {
					outputs = [...outputs, val.value || ''];
					onOutputsChange?.(outputs);
				} else if (val && val.type === 'read') {
					pendingInputVar = val.variable || '';
					isPaused = true;
					return;
				} else if (val && val.type === 'clear') {
					outputs = [];
					onOutputsChange?.(outputs);
				}

				chunkSteps += 1;
				if (!isStepMode && chunkSteps >= executionChunkSize) {
					scheduleRunNext();
					return;
				}

				result = generator.next();
			}

			if (interpreter) {
				variables = interpreter.getGlobalVariables();
			}
			clearScheduledRun();
			isRunning = false;
			isStepMode = false;
			isPaused = false;
			activeLine = 0;
			stopRequested = false;
			interpreter = null;
			generator = null;
			onSuccess?.();
		} catch (error: unknown) {
			if (interpreter) {
				variables = interpreter.getGlobalVariables();
			}
			clearScheduledRun();
			setExecutionError(error);
			isRunning = false;
			isStepMode = false;
			isPaused = false;
			stopRequested = false;
			interpreter = null;
			generator = null;
		}
	}

	function handleStep() {
		if (pendingInputVar) return;
		if (language === 'javascript') {
			if (!isRunning) {
				startExecution(true);
			} else if (isPaused) {
				isPaused = false;
				jsSession.step();
			}
			return;
		}
		if (!isRunning) {
			startExecution(true);
		} else {
			runNext();
		}
	}

	function submitInput(e?: Event) {
		if (e) e.preventDefault();
		if (!pendingInputVar) return;

		const value = currentInputValue;
		currentInputValue = '';
		pendingInputVar = null;
		isPaused = false;

		outputs = [...outputs, `${value}\n`];
		onOutputsChange?.(outputs);

		if (pendingPromptResolver) {
			const resolver = pendingPromptResolver;
			pendingPromptResolver = null;
			resolver(value);
			return;
		}

		runNext(value);
	}

	function handleStop() {
		hasRun = false;
		pendingPromptResolver = null;
		pendingInputVar = null;
		if (language === 'javascript') {
			jsSession.stop();
			isRunning = false;
			isPaused = false;
			activeLine = 0;
			return;
		}
		stopRequested = true;
		finishStoppedExecution();
	}

	function handleReset() {
		hasRun = false;
		pendingPromptResolver = null;
		if (hasHtmlPreview) {
			htmlActiveTab = 'preview';
			renderHtmlPreview(true);
		}
		if (language === 'javascript') {
			jsSession.stop();
		}
		clearScheduledRun();
		activeLine = 0;
		errorLine = 0;
		isRunning = false;
		isPaused = false;
		isStepMode = false;
		stopRequested = false;
		variables = {};
		outputs = [];
		errorMsg = '';
		errorSourceCode = '';
		pendingInputVar = null;
		currentInputValue = '';
		interpreter = null;
		generator = null;
		resultsVisible = true;
	}

	function toggleResults() {
		resultsVisible = !resultsVisible;
	}
</script>

{#snippet consoleContent()}
	<div class="terminal-box notranslate" translate="no">
		<div class="terminal-content notranslate" translate="no" spellcheck="false">
			{#if outputs.length > 0}
				<div class="terminal-line">{outputs.join('')}</div>
			{/if}

			{#if pendingInputVar}
				<div class="terminal-input-prompt">
					<form onsubmit={submitInput} class="input-form">
						<Text size="sm" variant="neutral">&gt;</Text>
						<input
							bind:this={terminalInputElement}
							type="text"
							bind:value={currentInputValue}
							placeholder={i18n.t('portugolRunner.inputPlaceholder')}
							aria-label={language === 'javascript'
								? i18n.t('portugolRunner.inputPlaceholder')
								: i18n.t('portugolRunner.inputLabel', { variable: pendingInputVar })}
							class="terminal-text-input"
							translate="no"
							spellcheck="false"
							autocomplete="off"
							autocorrect="off"
							autocapitalize="off"
						/>
						<button
							type="submit"
							aria-label={i18n.t('portugolRunner.sendInput')}
							style="display: none;"
						></button>
					</form>
				</div>
			{/if}

			{#if outputs.length === 0 && !pendingInputVar}
				<div class="terminal-empty">{i18n.t('portugolRunner.emptyConsole')}</div>
			{/if}
		</div>
	</div>
{/snippet}

{#snippet previewContent()}
	<div class="html-preview-box notranslate" translate="no">
		{#if isFloatingDragging || isDragging || isHorizontalDragging}
			<div class="html-preview-drag-shield" role="presentation"></div>
		{/if}
		{#if !isExpandedPreview}
			<iframe
				title="Preview"
				class="html-preview-iframe"
				sandbox="allow-scripts"
				srcdoc={htmlPreviewCode}
			></iframe>
		{:else}
			<div class="html-preview-expanded-notice">
				<Text size="sm" variant="secondary">
					{i18n.t('portugolRunner.previewExpand')}
				</Text>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet resultsHeader()}
	{#if hasHtmlPreview}
		<div class="html-tab-group">
			<button
				type="button"
				class="html-tab-btn"
				class:active={htmlActiveTab === 'preview'}
				onclick={() => (htmlActiveTab = 'preview')}
			>
				Visualização
			</button>
			<button
				type="button"
				class="html-tab-btn"
				class:active={htmlActiveTab === 'console'}
				onclick={() => (htmlActiveTab = 'console')}
			>
				Console{#if outputs.length > 0}
					({outputs.length}){/if}
			</button>
			<button
				type="button"
				class="html-tab-btn html-expand-btn"
				class:active={isExpandedPreview}
				title={i18n.t('portugolRunner.previewExpand')}
				aria-label={i18n.t('portugolRunner.previewExpand')}
				onclick={() => {
					htmlActiveTab = 'preview';
					isExpandedPreview = true;
				}}
			>
				<CornersOutIcon size={14} />
			</button>
		</div>
	{:else}
		<span>{i18n.t('portugolRunner.consoleTitle')}</span>
	{/if}
	<div class="results-header-actions">
		{#if onToggleResultsSide}
			<IconButton
				variant="ghost"
				size="sm"
				label={resultsSide === 'left'
					? i18n.t('portugolRunner.moveResultsRight')
					: i18n.t('portugolRunner.moveResultsLeft')}
				onclick={onToggleResultsSide}
			>
				{#if resultsSide === 'left'}
					<ArrowRightIcon size={14} />
				{:else}
					<ArrowLeftIcon size={14} />
				{/if}
			</IconButton>
		{/if}
		<button type="button" class="collapse-btn" onclick={toggleResults}>
			{i18n.t('portugolRunner.hideResults')}
		</button>
	</div>
{/snippet}

{#snippet variablesContent()}
	<div class="variables-box notranslate" translate="no" spellcheck="false">
		{#if Object.keys(variables).length > 0}
			<table class="variables-table">
				<thead>
					<tr>
						<th>{i18n.t('portugolRunner.variableName')}</th>
						<th>{i18n.t('portugolRunner.variableType')}</th>
						<th>{i18n.t('portugolRunner.variableValue')}</th>
					</tr>
				</thead>
				<tbody>
					{#each Object.entries(variables) as [name, info] (name)}
						<tr>
							<td class="var-name">{name}</td>
							<td class="var-type">{info.type}</td>
							<td class="var-value">
								{#if info.value === undefined}
									{i18n.t('portugolRunner.emptyValue')}
								{:else if ['caractere', 'caracter', 'cadeia', 'string', 'texto'].includes(info.type)}
									"{info.value}"
								{:else}
									{String(info.value)}
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<div class="variables-empty">{i18n.t('portugolRunner.noVariables')}</div>
		{/if}
	</div>
{/snippet}

<svelte:window onkeydown={handleWindowKeydown} />

<div
	class="portugol-runner"
	class:fill
	class:is-resizing={isDragging || isFloatingDragging || isHorizontalDragging}
	style="--runner-font-size: {fontSize}px;"
	style:height
>
	{#if isDragging || isFloatingDragging || isHorizontalDragging}
		<div
			class="runner-drag-shield-global"
			class:horizontal={isHorizontalDragging}
			onmouseup={stopAllDragging}
			role="presentation"
		></div>
	{/if}
	<Stack gap="sm" fullHeight={true}>
		<!-- Grid Layout do Editor + Terminal/Variáveis -->
		<div class="runner-workspace">
			<div
				class="workspace-grid"
				style={sidebarHidden
					? 'grid-template-columns: 100% 0px 0px'
					: 'grid-template-columns: ' +
						editorWidthPercent +
						'% 12px calc(' +
						(100 - editorWidthPercent) +
						'% - 12px)'}
			>
				<!-- Editor de Código -->
				<div class="editor-col">
					{#if floatingActions}
						<div class="runner-floating-actions">
							{@render floatingActions()}
						</div>
					{/if}
					<CodeEditor
						bind:code
						{historyKey}
						{language}
						{activeLine}
						followActiveLine={isRunning && isStepMode}
						{errorLine}
						{showLineNumbers}
						{autoCloseBrackets}
						{autoCloseQuotes}
						{lineWrapping}
						disabled={disabled || (isRunning && !isPaused)}
						{onsave}
					/>
					{#if isFocusMode && isRunning}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="editor-blocked-overlay" onclick={handleStop}></div>
					{/if}
					{#if fileName}
						<div class="runner-editor-watermark notranslate" aria-hidden="true" translate="no">
							{fileName}
						</div>
					{/if}

					<!-- Controles de Ação Flutuantes (Apenas Ícones) -->
					<div class="runner-floating-controls">
						{#if language !== 'css' || hasHtmlPreview}
							<Button
								variant={isRunning ? 'error' : 'primary'}
								size="sm"
								onclick={() => (isRunning ? handleStop() : startExecution(false))}
								{disabled}
								title={isRunning ? i18n.t('portugolRunner.stop') : i18n.t('portugolRunner.run')}
							>
								{#if isRunning}
									<XIcon size={16} />
								{:else}
									<PlayIcon size={16} />
								{/if}
							</Button>
						{/if}
						{#if language === 'portugol' || language === 'javascript'}
							<Button
								variant="secondary"
								size="sm"
								onclick={handleStep}
								disabled={disabled ||
									Boolean(pendingInputVar) ||
									(isRunning && !isStepMode && !isPaused)}
								title={i18n.t('portugolRunner.step')}
							>
								<SkipForwardIcon size={16} />
							</Button>
						{/if}
						<Button
							variant="secondary"
							size="sm"
							onclick={handleReset}
							{disabled}
							title={i18n.t('portugolRunner.reset')}
						>
							<RotateCwIcon size={16} />
						</Button>
						{#if hasRun && !isRunning}
							<Button
								variant="secondary"
								size="sm"
								onclick={toggleResults}
								title={resultsVisible
									? i18n.t('portugolRunner.hideResults')
									: i18n.t('portugolRunner.showResults')}
							>
								<TerminalIcon size={16} />
							</Button>
						{/if}
						{#if onsave && showSaveButton !== false}
							<Button
								variant="secondary"
								size="sm"
								onclick={() => onsave?.(false)}
								disabled={disabled || isRunning}
								title={i18n.t('portugolRunner.save')}
							>
								<SaveIcon size={16} />
							</Button>
						{/if}

						<QuickActions align="right">
							{#snippet trigger(toggle)}
								<Button
									variant="secondary"
									size="sm"
									onclick={toggle}
									disabled={disabled || isRunning}
									title={i18n.t('portugolRunner.settingsTitle')}
								>
									<SettingsIcon size={16} />
								</Button>
							{/snippet}

							{#if language === 'portugol'}
								<MenuItem
									checked={strictIndent}
									onclick={() => (strictIndent = !strictIndent)}
									align="left"
									data-menu-persistent
								>
									<Inline gap="sm" align="center">
										{#if strictIndent}
											<CheckIcon size={14} />
										{:else}
											<span style="width: 14px"></span>
										{/if}
										<span>{i18n.t('portugolRunner.strictIndentLabel')}</span>
									</Inline>
								</MenuItem>
							{/if}

							<MenuItem
								checked={autoCloseBrackets}
								onclick={() => (autoCloseBrackets = !autoCloseBrackets)}
								align="left"
								data-menu-persistent
							>
								<Inline gap="sm" align="center">
									{#if autoCloseBrackets}
										<CheckIcon size={14} />
									{:else}
										<span style="width: 14px"></span>
									{/if}
									<span>{i18n.t('portugolRunner.autoCloseBracketsLabel')}</span>
								</Inline>
							</MenuItem>

							<MenuItem
								checked={autoCloseQuotes}
								onclick={() => (autoCloseQuotes = !autoCloseQuotes)}
								align="left"
								data-menu-persistent
							>
								<Inline gap="sm" align="center">
									{#if autoCloseQuotes}
										<CheckIcon size={14} />
									{:else}
										<span style="width: 14px"></span>
									{/if}
									<span>{i18n.t('portugolRunner.autoCloseQuotesLabel')}</span>
								</Inline>
							</MenuItem>

							{#if hasHtmlPreview}
								<MenuItem
									checked={htmlLivePreview}
									onclick={() => (htmlLivePreview = !htmlLivePreview)}
									align="left"
									data-menu-persistent
								>
									<Inline gap="sm" align="center">
										{#if htmlLivePreview}
											<CheckIcon size={14} />
										{:else}
											<span style="width: 14px"></span>
										{/if}
										<span>{i18n.t('portugolRunner.htmlLivePreviewLabel')}</span>
									</Inline>
								</MenuItem>
							{/if}

							<MenuItem
								checked={lineWrapping}
								onclick={() => (lineWrapping = !lineWrapping)}
								align="left"
								data-menu-persistent
							>
								<Inline gap="sm" align="center">
									{#if lineWrapping}
										<CheckIcon size={14} />
									{:else}
										<span style="width: 14px"></span>
									{/if}
									<span>{i18n.t('portugolRunner.lineWrappingLabel')}</span>
								</Inline>
							</MenuItem>

							<MenuItem
								checked={isFocusMode}
								onclick={() => (isFocusMode = !isFocusMode)}
								align="left"
								data-menu-persistent
							>
								<Inline gap="sm" align="center">
									{#if isFocusMode}
										<CheckIcon size={14} />
									{:else}
										<span style="width: 14px"></span>
									{/if}
									<span>{i18n.t('portugolRunner.settingsFocusModeLabel')}</span>
								</Inline>
							</MenuItem>

							<MenuItem align="left" data-menu-persistent>
								<Stack gap="xs" fullWidth>
									<Inline justify="between" fullWidth>
										<Text size="sm" weight="bold">{i18n.t('portugolRunner.fontSizeLabel')}</Text>
										<Text size="sm" weight="bold" variant="secondary">{fontSize}px</Text>
									</Inline>
									<div role="presentation" onclick={(e) => e.stopPropagation()}>
										<Range min={12} max={24} bind:value={fontSize} />
									</div>
								</Stack>
							</MenuItem>

							<div class="zoom-hint-box" data-menu-persistent>
								<Text size="xs" variant="secondary" align="center">
									{i18n.t('portugolRunner.zoomHint')}
								</Text>
							</div>
						</QuickActions>
					</div>
				</div>

				<!-- Barra de redimensionamento -->
				<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
				<div
					class="resize-bar"
					class:dragging={isDragging}
					class:hidden={sidebarHidden}
					onmousedown={startResize}
					role="separator"
					aria-valuenow={editorWidthPercent}
				></div>

				<!-- Terminal de I/O e inspetor de variáveis -->
				<div
					class="sidebar-col"
					class:hidden={!resultsPanelVisible || (externalResults && !isPortalLeft)}
					class:focus-floating={isFocusMode && !isPortalLeft}
					class:portal-left={isPortalLeft}
					style="grid-template-rows: {sidebarRows}"
					style:--floating-width={isFocusMode && !isPortalLeft ? `${floatingWidth}px` : undefined}
					use:portalTargetAction={isPortalLeft ? resultsPortalTarget : null}
				>
					{#if isFocusMode && !isPortalLeft}
						<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
						<div
							class="floating-resize-handle"
							class:dragging={isFloatingDragging}
							onmousedown={startFloatingResize}
							role="separator"
						></div>
					{/if}
					<!-- Console/Terminal ou Prévia HTML -->
					{#if resultsVisible}
						<div class="terminal-card" style="grid-row: 1;">
							{#if isFocusMode || isPortalLeft}
								<div class="focus-panel-header">
									{@render resultsHeader()}
								</div>
								{#if hasHtmlPreview && htmlActiveTab === 'preview'}
									{@render previewContent()}
								{:else}
									{@render consoleContent()}
								{/if}
							{:else}
								<Panel padding="none" maxWidth="none" fullHeight={true} shadow={false}>
									<div class="panel-header">
										{@render resultsHeader()}
									</div>
									{#if hasHtmlPreview && htmlActiveTab === 'preview'}
										{@render previewContent()}
									{:else}
										{@render consoleContent()}
									{/if}
								</Panel>
							{/if}
						</div>
					{/if}

					<!-- Barra de redimensionamento horizontal -->
					{#if resultsVisible && language === 'portugol'}
						<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
						<div
							class="horizontal-resize-bar"
							class:dragging={isHorizontalDragging}
							onmousedown={startHorizontalResize}
							role="separator"
							aria-valuenow={consoleHeightPercent}
							style="grid-row: 2;"
						></div>
					{/if}

					<!-- Inspetor de Variáveis (apenas Portugol) -->
					{#if resultsVisible && language === 'portugol'}
						<div class="variables-panel-wrapper" style="grid-row: 3;">
							{#if isFocusMode || isPortalLeft}
								<div class="focus-panel-header">
									<span>{i18n.t('portugolRunner.variablesTitle')}</span>
								</div>
								{@render variablesContent()}
							{:else}
								<Panel padding="none" maxWidth="none" fullHeight={true} shadow={false}>
									<div class="panel-header">
										<span>{i18n.t('portugolRunner.variablesTitle')}</span>
									</div>
									{@render variablesContent()}
								</Panel>
							{/if}
						</div>
					{/if}
				</div>
			</div>
		</div>

		<!-- Alerta de erro de compilação/execução -->
		{#if errorMsg}
			<Alert type="error" title={i18n.t('portugolRunner.executionError')}>
				<Inline align="start" gap="sm" wrap fullWidth>
					<TriangleAlertIcon size="16" />
					<span class="error-message">{errorMsg}</span>
					{#if fullErrorMsg.length > errorMsg.length}
						<Button variant="secondary" size="sm" onclick={() => (errorDetailsOpen = true)}>
							{i18n.t('portugolRunner.errorDetails')}
						</Button>
					{/if}
				</Inline>
			</Alert>
		{/if}

		<Dialog
			open={errorDetailsOpen}
			title={i18n.t('portugolRunner.errorDetailsTitle')}
			onClose={() => (errorDetailsOpen = false)}
		>
			<Text tag="p">{fullErrorMsg}</Text>
		</Dialog>
	</Stack>

	<dialog
		bind:this={expandedDialogEl}
		class="expanded-preview-dialog notranslate"
		translate="no"
		aria-label={i18n.t('portugolRunner.previewExpand')}
		oncancel={(e) => {
			e.preventDefault();
			closeExpandedPreview();
		}}
	>
		{#if isExpandedPreview}
			{#if isDockDragging}
				<div class="expanded-drag-shield" role="presentation"></div>
			{/if}

			<div
				class="expanded-preview-viewport"
				class:is-mobile={previewDevice === 'mobile'}
				class:is-desktop={previewDevice === 'desktop'}
			>
				<div class="expanded-preview-frame" class:mobile-frame={previewDevice === 'mobile'}>
					<iframe
						title="Preview Expandido"
						class="expanded-preview-iframe"
						class:dragging={isDockDragging}
						sandbox="allow-scripts"
						srcdoc={htmlPreviewCode}
					></iframe>
				</div>
			</div>

			<!-- Floating Draggable Dock -->
			<div
				bind:this={dockEl}
				class="expanded-preview-dock"
				class:dragging={isDockDragging}
				style={dockStyle}
				role="toolbar"
				tabindex={0}
				aria-label={i18n.t('portugolRunner.view')}
				onmousedown={startDockDrag}
			>
				<div class="dock-drag-handle" title="Arrastar dock" aria-hidden="true">
					<GripVerticalIcon size={14} />
				</div>

				<div class="dock-device-switcher" role="group" aria-label={i18n.t('portugolRunner.view')}>
					<button
						type="button"
						class="dock-btn"
						class:active={previewDevice === 'desktop'}
						aria-pressed={previewDevice === 'desktop'}
						title={i18n.t('portugolRunner.previewDesktop')}
						aria-label={i18n.t('portugolRunner.previewDesktop')}
						onclick={() => (previewDevice = 'desktop')}
					>
						<DesktopIcon size={16} />
					</button>
					<button
						type="button"
						class="dock-btn"
						class:active={previewDevice === 'mobile'}
						aria-pressed={previewDevice === 'mobile'}
						title={i18n.t('portugolRunner.previewMobile')}
						aria-label={i18n.t('portugolRunner.previewMobile')}
						onclick={() => (previewDevice = 'mobile')}
					>
						<DeviceMobileIcon size={16} />
					</button>
				</div>

				<div class="dock-divider" role="separator" aria-orientation="vertical"></div>

				<button
					type="button"
					class="dock-btn dock-close-btn"
					onclick={closeExpandedPreview}
					title={i18n.t('portugolRunner.previewCollapse')}
					aria-label={i18n.t('portugolRunner.previewCollapse')}
				>
					<XIcon size={16} />
				</button>
			</div>
		{/if}
	</dialog>
</div>

<style>
	.focus-panel-header {
		padding: var(--space-xs) var(--space-sm);
		font-size: var(--font-size-sm);
		font-weight: bold;
		border-bottom: var(--border-width) solid var(--border-color);
		background: var(--bg-secondary);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-xs);
		box-sizing: border-box;
		flex: 0 0 auto;
	}

	.results-header-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--space-xs);
		flex-shrink: 0;
	}

	.editor-blocked-overlay {
		position: absolute;
		inset: 0;
		z-index: 40;
		cursor: pointer;
		background: rgba(0, 0, 0, 0.22);
		box-sizing: border-box;
	}

	.sidebar-col.focus-floating {
		position: absolute;
		right: 8px;
		top: 8px;
		width: var(--floating-width, 320px) !important;
		max-width: 90%;
		max-height: 90%;
		z-index: 50;
		background: transparent;
		border: none;
		box-shadow: none;
		overflow: visible;
		display: grid;
		gap: 0px;
		transition:
			opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1),
			transform 0.2s cubic-bezier(0.16, 1, 0.3, 1),
			visibility 0.2s;
		opacity: 1;
		transform: scale(1);
		visibility: visible;
		pointer-events: auto;
	}

	.sidebar-col.focus-floating.hidden {
		display: grid !important;
		opacity: 0 !important;
		transform: scale(0.95) !important;
		pointer-events: none !important;
		visibility: hidden !important;
	}

	.sidebar-col.focus-floating .terminal-card,
	.sidebar-col.focus-floating .variables-panel-wrapper,
	.sidebar-col.portal-left .terminal-card,
	.sidebar-col.portal-left .variables-panel-wrapper {
		background: var(--bg-primary);
		border: var(--border-width) solid var(--border-color);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-sm);
		overflow: hidden;
		display: flex;
		flex-direction: column;
		min-height: 80px;
	}

	.sidebar-col.portal-left {
		position: absolute;
		inset: var(--space-sm);
		width: auto;
		height: auto;
		z-index: var(--z-floating, 50);
		background: transparent;
		border: none;
		box-shadow: none;
		overflow: visible;
		display: grid;
		gap: 0px;
		pointer-events: auto;
	}

	.sidebar-col.focus-floating .horizontal-resize-bar,
	.sidebar-col.portal-left .horizontal-resize-bar {
		height: 6px;
	}

	.floating-resize-handle {
		position: absolute;
		left: -4px;
		top: 0;
		bottom: 0;
		width: 8px;
		cursor: ew-resize;
		z-index: 60;
		background: transparent;
	}

	.portugol-runner {
		position: relative;
		width: 100%;
		height: 100%;
		min-height: min(28rem, 60dvh);
		overflow: visible !important;
	}

	.portugol-runner.fill {
		min-height: 0;
		flex: 1 1 auto;
		display: flex;
		flex-direction: column;
	}

	.runner-workspace {
		position: relative;
		flex: 1;
		min-height: 0;
		width: 100%;
	}

	.runner-floating-actions {
		position: absolute;
		top: var(--space-sm);
		right: var(--space-sm);
		z-index: 20;
		display: inline-flex;
		align-items: center;
		gap: var(--space-xs);
	}

	.runner-editor-watermark {
		position: absolute;
		bottom: 64px;
		right: 16px;
		z-index: 10;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--text-secondary);
		opacity: 0.35;
		pointer-events: none;
		user-select: none;
		background-color: var(--bg-primary);
		padding: 2px 6px;
		border: var(--border-width) solid var(--border-color);
		border-radius: var(--radius-sm);
		box-shadow: var(--shadow-sm);
	}

	.runner-floating-controls {
		position: absolute;
		bottom: 16px;
		right: 16px;
		z-index: 70;
		display: flex;
		align-items: center;
		gap: var(--space-sm);
		background: transparent;
		border: none;
		box-shadow: none;
		padding: 0;
	}

	.workspace-grid {
		display: grid;
		gap: 0px;
		width: 100%;
		height: 100%;
		flex: 1;
		min-height: 0;
	}

	.editor-col {
		position: relative;
		min-width: 0;
		min-height: 0;
		height: 100%;
	}

	.resize-bar {
		grid-column: 2;
		width: 12px;
		cursor: col-resize;
		background: transparent;
		display: flex;
		justify-content: center;
		align-self: stretch;
		z-index: 10;
		position: relative;
		opacity: 0.25;
		transition: opacity 0.2s ease;
	}

	.resize-bar:hover,
	.resize-bar.dragging {
		opacity: 1;
	}

	.resize-bar::before {
		content: '';
		width: 1px;
		background-image: linear-gradient(to bottom, var(--border-color) 60%, transparent 40%);
		background-size: 1px 10px;
		height: 100%;
		transition:
			background-color 0.2s,
			width 0.2s;
	}

	.resize-bar:hover::before,
	.resize-bar.dragging::before {
		background-image: none;
		background-color: var(--accent-primary);
		width: 2px;
	}

	.resize-bar.hidden {
		display: none;
	}

	.sidebar-col {
		display: grid;
		gap: 0px;
		height: 100%;
		min-width: 0;
		min-height: 0;
	}

	.sidebar-col.hidden {
		display: none;
	}

	.terminal-card {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		box-sizing: border-box;
	}

	.terminal-box {
		color: var(--text-primary);
		font-family: var(--font-mono);
		font-size: calc(var(--runner-font-size, 14px) - 1px);
		line-height: 1.45;
		overflow-y: auto;
		flex: 1;
		min-height: 0;
		padding: 16px;
	}

	.terminal-content {
		display: flex;
		flex-direction: column;
		height: 100%;
	}

	.terminal-line {
		white-space: pre-wrap;
		word-break: break-all;
	}

	.terminal-empty {
		color: var(--text-secondary);
		font-style: italic;
		margin: auto;
		text-align: center;
	}

	.terminal-input-prompt {
		margin-top: 8px;
		border-top: 1px dashed var(--border-color);
		padding-top: 8px;
	}

	.input-form {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.terminal-text-input {
		flex: 1;
		background: var(--bg-secondary);
		border: var(--border-width) solid var(--border-color);
		color: var(--text-primary);
		padding: 4px 8px;
		font-family: inherit;
		font-size: inherit;
		border-radius: var(--radius-sm);
		outline: none;
	}

	.terminal-text-input:focus {
		border-color: var(--accent-primary);
	}

	.variables-panel-wrapper {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		box-sizing: border-box;
	}

	.variables-box {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 16px;
		font-size: calc(var(--runner-font-size, 14px) - 1px);
	}

	.variables-empty {
		color: var(--text-secondary);
		font-style: italic;
		text-align: center;
		padding: 12px 0;
	}

	.variables-table {
		width: 100%;
		border-collapse: collapse;
		font-size: inherit;
	}

	.variables-table th,
	.variables-table td {
		padding: 6px 12px;
		text-align: left;
		border-bottom: 1px solid var(--border-color);
	}

	.variables-table th {
		color: var(--text-secondary);
		font-weight: 500;
	}

	.var-name {
		font-family: var(--font-mono);
		color: var(--accent-primary);
	}

	.var-type {
		font-family: var(--font-mono);
		color: var(--text-secondary);
	}

	.var-value {
		font-family: var(--font-mono);
		color: var(--text-primary);
	}

	.error-message {
		flex: 1 1 18rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.panel-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		background: var(--bg-secondary);
		border-bottom: var(--border-width) solid var(--border-color);
		padding: 8px 12px;
		color: var(--text-primary);
		font-family: var(--font-body);
		font-size: var(--text-xs);
		font-weight: 800;
		line-height: 1.25;
		text-transform: uppercase;
		letter-spacing: 0;
		user-select: none;
	}

	.panel-header span {
		display: inline-flex;
		align-items: center;
		min-height: 1.25em;
	}

	.collapse-btn {
		background: transparent;
		border: none;
		color: var(--text-secondary);
		font-family: inherit;
		font-size: 11px;
		cursor: pointer;
		text-transform: uppercase;
		font-weight: 800;
		padding: 2px 6px;
		border-radius: var(--radius-sm);
		transition:
			color 0.15s ease,
			background-color 0.15s ease;
	}

	.collapse-btn:hover {
		color: var(--text-primary);
		background: rgba(0, 0, 0, 0.05);
	}

	.horizontal-resize-bar {
		grid-row: 2;
		height: 12px;
		cursor: row-resize;
		background: transparent;
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 10;
		position: relative;
		opacity: 0.25;
		transition: opacity 0.2s ease;
	}

	.horizontal-resize-bar:hover,
	.horizontal-resize-bar.dragging {
		opacity: 1;
	}

	.horizontal-resize-bar::before {
		content: '';
		height: 1px;
		width: 100%;
		background-image: linear-gradient(to right, var(--border-color) 60%, transparent 40%);
		background-size: 10px 1px;
		transition:
			background-color 0.2s,
			height 0.2s;
	}

	.horizontal-resize-bar:hover::before,
	.horizontal-resize-bar.dragging::before {
		background-image: none;
		background-color: var(--accent-primary);
		height: 2px;
	}

	@media (max-width: 900px) {
		.portugol-runner {
			height: 100%;
			min-height: 0;
		}

		.runner-workspace {
			display: flex;
			flex-direction: column;
			flex: 1 1 auto;
			min-height: 0;
			overflow: hidden;
		}

		.workspace-grid {
			display: flex;
			flex-direction: column;
			flex: 1 1 auto;
			height: 100%;
			gap: var(--space-sm);
			min-height: 0;
			overflow: hidden;
			padding: 0;
		}

		.runner-floating-actions {
			position: absolute;
			top: var(--space-sm);
			right: var(--space-sm);
			justify-content: flex-end;
		}

		.editor-col {
			height: auto;
			flex: 1 1 0;
		}

		.resize-bar {
			display: none;
		}

		.sidebar-col {
			display: flex;
			flex-direction: column;
			gap: var(--space-sm);
			height: auto;
			min-height: 0;
		}

		.sidebar-col.portal-left .terminal-card,
		.sidebar-col.portal-left .variables-panel-wrapper {
			height: 100%;
			flex: 1 1 auto;
		}

		.terminal-card {
			height: 180px;
			flex: 0 0 180px;
		}

		.variables-panel-wrapper {
			height: 160px;
			flex: 0 0 160px;
		}

		.horizontal-resize-bar {
			display: none;
		}
	}

	.zoom-hint-box {
		padding: var(--space-xs) var(--space-md);
		border-top: var(--border-width) solid var(--border-color);
		margin-top: var(--space-xs);
		background-color: var(--bg-secondary);
		text-align: center;
		white-space: normal;
		word-break: break-word;
	}

	.html-preview-box {
		position: relative;
		display: flex;
		flex-direction: column;
		flex: 1 1 auto;
		min-width: 0;
		min-height: 0;
		height: 100%;
		width: 100%;
		background-color: #ffffff;
		overflow: hidden;
	}

	.html-preview-drag-shield {
		position: absolute;
		inset: 0;
		z-index: 10;
		background: transparent;
	}

	.html-preview-iframe {
		display: block;
		flex: 1 1 auto;
		min-width: 0;
		min-height: 0;
		width: 100%;
		height: 100%;
		border: none;
		background-color: #ffffff;
	}

	.html-tab-group {
		display: flex;
		align-items: center;
		gap: 4px;
	}

	.html-tab-btn {
		background: transparent;
		border: 1px solid transparent;
		color: var(--text-secondary);
		font-family: inherit;
		font-size: 11px;
		cursor: pointer;
		text-transform: uppercase;
		font-weight: 800;
		padding: 2px 8px;
		border-radius: var(--radius-sm);
		transition:
			color 0.15s ease,
			background-color 0.15s ease,
			border-color 0.15s ease;
	}

	.html-tab-btn:hover {
		color: var(--text-primary);
		background: rgba(0, 0, 0, 0.05);
	}

	.html-tab-btn.active {
		color: var(--text-primary);
		background: var(--bg-primary);
		border-color: var(--border-color);
	}

	.portugol-runner.is-resizing {
		user-select: none;
	}

	.runner-drag-shield-global {
		position: fixed;
		inset: 0;
		z-index: 99999;
		cursor: ew-resize;
		background: transparent;
	}

	.runner-drag-shield-global.horizontal {
		cursor: ns-resize;
	}

	.html-tab-btn.html-expand-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 3px 6px;
		margin-left: 2px;
	}

	.html-preview-expanded-notice {
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 1 1 auto;
		width: 100%;
		height: 100%;
		background: var(--bg-surface);
		padding: var(--space-md);
		text-align: center;
	}

	.expanded-preview-dialog {
		position: fixed;
		inset: 0;
		width: 100vw;
		height: 100vh;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: 0;
		border: none;
		background: var(--bg-surface);
		overflow: hidden;
		z-index: 2147483647;
	}

	.expanded-preview-dialog::backdrop {
		background: transparent;
	}

	.expanded-drag-shield {
		position: absolute;
		inset: 0;
		z-index: 10001;
		background: transparent;
		cursor: grabbing;
	}

	.expanded-preview-viewport {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--bg-secondary);
		overflow: hidden;
	}

	.expanded-preview-viewport.is-desktop {
		background: #ffffff;
	}

	.expanded-preview-frame {
		width: 100%;
		height: 100%;
		border: none;
		background: #ffffff;
		transition:
			width 0.25s cubic-bezier(0.16, 1, 0.3, 1),
			height 0.25s cubic-bezier(0.16, 1, 0.3, 1),
			box-shadow 0.25s cubic-bezier(0.16, 1, 0.3, 1),
			border-radius 0.25s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.expanded-preview-frame.mobile-frame {
		width: 375px;
		height: 667px;
		max-height: 90vh;
		border-radius: var(--radius-sm);
		box-shadow: var(--shadow-xl);
		overflow: hidden;
		border: 1px solid var(--border-subtle);
	}

	.expanded-preview-iframe {
		width: 100%;
		height: 100%;
		border: none;
		display: block;
		background: #ffffff;
	}

	.expanded-preview-iframe.dragging {
		pointer-events: none;
	}

	.expanded-preview-dock {
		position: absolute;
		z-index: 10002;
		display: inline-flex;
		align-items: center;
		gap: var(--space-xs);
		padding: 4px 8px;
		background: var(--bg-primary);
		border: var(--border-width) solid var(--border-color);
		border-radius: var(--radius-sm);
		box-shadow: var(--shadow-lg);
		backdrop-filter: blur(8px);
		user-select: none;
		cursor: grab;
	}

	.expanded-preview-dock.dragging {
		cursor: grabbing;
	}

	.dock-drag-handle {
		display: flex;
		align-items: center;
		color: var(--text-tertiary);
		padding-left: 2px;
	}

	.dock-device-switcher {
		display: inline-flex;
		align-items: center;
		background: var(--bg-secondary);
		border-radius: var(--radius-sm);
		padding: 2px;
		gap: 2px;
	}

	.dock-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: none;
		background: transparent;
		color: var(--text-secondary);
		font-family: inherit;
		font-size: var(--text-xs);
		font-weight: 500;
		padding: 6px;
		border-radius: var(--radius-sm);
		cursor: pointer;
		transition:
			color 0.15s ease,
			background-color 0.15s ease,
			box-shadow 0.15s ease;
	}

	.dock-btn:hover {
		color: var(--text-primary);
	}

	.dock-device-switcher .dock-btn.active {
		background: var(--bg-primary);
		color: var(--text-primary);
		box-shadow: var(--shadow-xs);
		font-weight: 600;
	}

	.dock-divider {
		width: 1px;
		height: 18px;
		background: var(--border-color);
		margin: 0 2px;
	}

	.dock-close-btn {
		background: var(--bg-secondary);
		color: var(--text-primary);
	}

	.dock-close-btn:hover {
		background: var(--bg-hover, var(--border-color));
	}
</style>
