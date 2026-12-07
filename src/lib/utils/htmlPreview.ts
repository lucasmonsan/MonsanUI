function sanitizeScriptNonce(nonce?: string): string {
	if (typeof nonce !== 'string') return '';
	const trimmed = nonce.trim();
	return /^[A-Za-z0-9+/=_-]+$/.test(trimmed) ? trimmed : '';
}

/**
 * Builds an HTML document string for the CodeRunner srcdoc preview iframe,
 * injecting console forwarding and safe internal anchor navigation.
 */
export function buildHtmlPreview(src: string, nonce?: string): string {
	const safeNonce = sanitizeScriptNonce(nonce);
	const scriptOpenTag = safeNonce ? `<script nonce="${safeNonce}">` : '<script>';
	const consoleBridge =
		`${scriptOpenTag}
(function() {
	function formatArg(arg) {
		if (arg === null) return 'null';
		if (arg === undefined) return 'undefined';
		if (typeof arg === 'object') {
			try { return JSON.stringify(arg); } catch (_) { return String(arg); }
		}
		return String(arg);
	}
	function send(type, args) {
		try {
			window.parent.postMessage({
				type: 'crocode_html_' + type,
				text: Array.from(args).map(formatArg).join(' ')
			}, '*');
		} catch (_) {}
	}
	var origLog = console.log;
	var origInfo = console.info;
	var origWarn = console.warn;
	var origError = console.error;
	console.log = function() { origLog.apply(console, arguments); send('output', arguments); };
	console.info = function() { origInfo.apply(console, arguments); send('output', arguments); };
	console.warn = function() { origWarn.apply(console, arguments); send('warn', arguments); };
	console.error = function() { origError.apply(console, arguments); send('error', arguments); };
	window.addEventListener('error', function(e) {
		send('error', ['Erro: ' + (e.message || 'Desconhecido') + (e.lineno ? ' (linha ' + e.lineno + ')' : '')]);
	});
	function getDocumentScrollBehavior() {
		try {
			if (window.getComputedStyle && document.documentElement) {
				var computed = window.getComputedStyle(document.documentElement).scrollBehavior;
				if (computed === 'smooth') return 'smooth';
			}
		} catch (_) {}
		return 'auto';
	}
	document.addEventListener('click', function(e) {
		var rawTarget = e.target;
		var el = rawTarget && rawTarget.nodeType === 3 ? rawTarget.parentElement : rawTarget;
		if (!el || typeof el.closest !== 'function') return;
		var link = el.closest('a[href]');
		if (!link) return;
		var href = link.getAttribute('href');
		if (!href || href.charAt(0) !== '#') return;
		e.preventDefault();
		var behavior = getDocumentScrollBehavior();
		if (href === '#') {
			window.scrollTo({ top: 0, behavior: behavior });
			return;
		}
		var rawId = href.slice(1);
		var targetId = rawId;
		try {
			targetId = decodeURIComponent(rawId);
		} catch (_) {}
		if (!targetId) {
			window.scrollTo({ top: 0, behavior: behavior });
			return;
		}
		var target = document.getElementById(targetId);
		if (!target && typeof document.getElementsByName === 'function') {
			var named = document.getElementsByName(targetId);
			if (named && named.length > 0) target = named[0];
		}
		if (target && typeof target.scrollIntoView === 'function') {
			target.scrollIntoView({ behavior: behavior });
		}
	});
})();
<` + `/script>`;

	if (/<head[^>]*>/i.test(src)) {
		return src.replace(/(<head[^>]*>)/i, `$1${consoleBridge}`);
	}
	if (/<html[^>]*>/i.test(src)) {
		return src.replace(/(<html[^>]*>)/i, `$1${consoleBridge}`);
	}
	return consoleBridge + src;
}
