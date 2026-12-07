import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildHtmlPreview } from '../dist/utils/htmlPreview.js';

function extractBridgeScript(html) {
	const match = html.match(/<script(?:\s+nonce="[^"]*")?>([\s\S]*?)<\/script>/);
	assert.ok(match, 'Expected injected bridge <script> in buildHtmlPreview output.');
	return match[1];
}

function setupPreviewSandbox({
	scrollBehavior = 'auto',
	elementsById = {},
	elementsByName = {}
} = {}) {
	const scrollToCalls = [];
	const listeners = {};
	const documentElement = {};

	const windowMock = {
		parent: { postMessage() {} },
		scrollTo(options) {
			scrollToCalls.push({ ...options });
		},
		getComputedStyle(el) {
			return el === documentElement ? { scrollBehavior } : { scrollBehavior: 'auto' };
		},
		addEventListener(type, fn) {
			listeners[`window:${type}`] = fn;
		}
	};

	const documentMock = {
		documentElement,
		addEventListener(type, fn) {
			listeners[`document:${type}`] = fn;
		},
		getElementById(id) {
			return elementsById[id] ?? null;
		},
		getElementsByName(name) {
			return elementsByName[name] ?? [];
		}
	};

	const html = buildHtmlPreview('<!doctype html><html><head></head><body></body></html>');
	const script = extractBridgeScript(html);

	vm.runInNewContext(script, {
		window: windowMock,
		document: documentMock,
		console: {
			log() {},
			info() {},
			warn() {},
			error() {}
		},
		Array,
		JSON,
		String,
		decodeURIComponent
	});

	return {
		scrollToCalls,
		dispatchClick(target) {
			let prevented = false;
			const event = {
				target,
				preventDefault() {
					prevented = true;
				}
			};
			listeners['document:click'](event);
			return { prevented };
		}
	};
}

function createLinkElement(href) {
	return {
		getAttribute(attr) {
			return attr === 'href' ? href : null;
		},
		closest(selector) {
			return selector === 'a[href]' ? this : null;
		}
	};
}

test('buildHtmlPreview injects bridge script into head, html or prepends as fallback', () => {
	const withHead = buildHtmlPreview('<html><head><title>x</title></head><body></body></html>');
	assert.ok(withHead.includes('<head><script>'));

	const withHtmlOnly = buildHtmlPreview('<html><body><p>oi</p></body></html>');
	assert.ok(withHtmlOnly.includes('<html><script>'));

	const fragment = buildHtmlPreview('<p>fragmento</p>');
	assert.ok(fragment.startsWith('<script>'));
});

test('buildHtmlPreview applies sanitized nonce attribute only when valid', () => {
	const withNonce = buildHtmlPreview('<html><head></head><body></body></html>', 'abc123+/=_-XYZ');
	assert.ok(withNonce.includes('<head><script nonce="abc123+/=_-XYZ">'));
	extractBridgeScript(withNonce);

	const withTrimmedNonce = buildHtmlPreview('<p>oi</p>', '  validNonce99  ');
	assert.ok(withTrimmedNonce.startsWith('<script nonce="validNonce99">'));

	const withEmptyNonce = buildHtmlPreview('<p>oi</p>', '   ');
	assert.ok(withEmptyNonce.startsWith('<script>'));

	const withMaliciousNonce = buildHtmlPreview('<p>oi</p>', 'bad"><script>alert(1)</script>');
	assert.ok(withMaliciousNonce.startsWith('<script>'));
	assert.equal(withMaliciousNonce.includes('nonce='), false);
});

test('scrolls to top on href="#" click and prevents default navigation', () => {
	const sandbox = setupPreviewSandbox();
	const result = sandbox.dispatchClick(createLinkElement('#'));

	assert.equal(result.prevented, true);
	assert.deepEqual(sandbox.scrollToCalls, [{ top: 0, behavior: 'auto' }]);
});

test('scrolls to element by id respecting document scroll-behavior', () => {
	const scrollCalls = [];
	const targetEl = {
		scrollIntoView(options) {
			scrollCalls.push({ ...options });
		}
	};
	const sandbox = setupPreviewSandbox({
		scrollBehavior: 'smooth',
		elementsById: { 'secao-1': targetEl }
	});

	const result = sandbox.dispatchClick(createLinkElement('#secao-1'));

	assert.equal(result.prevented, true);
	assert.deepEqual(scrollCalls, [{ behavior: 'smooth' }]);
});

test('falls back to getElementsByName, handles text node targets and malformed URI hashes safely', () => {
	const nameCalls = [];
	const decodedCalls = [];
	const namedTarget = {
		scrollIntoView(options) {
			nameCalls.push({ ...options });
		}
	};
	const decodedTarget = {
		scrollIntoView(options) {
			decodedCalls.push({ ...options });
		}
	};
	const sandbox = setupPreviewSandbox({
		elementsById: { seção: decodedTarget },
		elementsByName: { 'ancora-nome': [namedTarget] }
	});

	const textNodeTarget = {
		nodeType: 3,
		parentElement: createLinkElement('#ancora-nome')
	};
	const nameResult = sandbox.dispatchClick(textNodeTarget);
	assert.equal(nameResult.prevented, true);
	assert.deepEqual(nameCalls, [{ behavior: 'auto' }]);

	const decodedResult = sandbox.dispatchClick(createLinkElement('#se%C3%A7%C3%A3o'));
	assert.equal(decodedResult.prevented, true);
	assert.deepEqual(decodedCalls, [{ behavior: 'auto' }]);

	assert.doesNotThrow(() => {
		const malformed = sandbox.dispatchClick(createLinkElement('#%E0%A4%A'));
		assert.equal(malformed.prevented, true);
	});
});

test('does not intercept external or non-hash links', () => {
	const sandbox = setupPreviewSandbox();
	const result = sandbox.dispatchClick(createLinkElement('https://example.com'));

	assert.equal(result.prevented, false);
	assert.deepEqual(sandbox.scrollToCalls, []);
});
