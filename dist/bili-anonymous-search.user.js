// ==UserScript==
// @name         B站搜索匿名化
// @version      0.1.0
// @author       LY
// @description  让 B 站搜索接口按未登录状态请求，去除搜索结果个性化。仅拦截综合搜索与分类搜索两个 API，保留 buvid 设备标识并重签 wbi。
// @match        https://www.bilibili.com/*
// @match        https://search.bilibili.com/*
// @grant        none
// @run-at       document-start
// @noframes
// ==/UserScript==

(function() {
	"use strict";
	var NAV_URL = "https://api.bilibili.com/x/web-interface/nav";
	var KEY_TTL_MS = 18e5;
	var RETRY_GAP_MS = 3e4;
	var cachedKeys = null;
	var lastFetchedAt = 0;
	var pendingFetch = null;
	function extractKey(keyUrl) {
		return keyUrl.slice(keyUrl.lastIndexOf("/") + 1, keyUrl.lastIndexOf("."));
	}
	async function fetchKeys(originalFetch) {
		let keys = null;
		try {
			const wbi = (await (await originalFetch(NAV_URL, {
				credentials: "omit",
				cache: "no-store"
			})).json())?.data?.wbi_img;
			if (wbi?.img_url && wbi?.sub_url) keys = {
				imgKey: extractKey(wbi.img_url),
				subKey: extractKey(wbi.sub_url)
			};
		} catch {}
		if (!keys) {
			const imgUrl = localStorage.getItem("wbi_img_url");
			const subUrl = localStorage.getItem("wbi_sub_url");
			if (imgUrl && subUrl) keys = {
				imgKey: extractKey(imgUrl),
				subKey: extractKey(subUrl)
			};
		}
		cachedKeys = keys;
		lastFetchedAt = Date.now();
		return keys;
	}
	function getCachedKeys() {
		if (cachedKeys && Date.now() - lastFetchedAt < KEY_TTL_MS) return cachedKeys;
		return null;
	}
	function ensureWbiKeys(originalFetch) {
		if (getCachedKeys()) return Promise.resolve(cachedKeys);
		if (!cachedKeys && Date.now() - lastFetchedAt < RETRY_GAP_MS) return Promise.resolve(null);
		if (!pendingFetch) pendingFetch = fetchKeys(originalFetch).finally(() => {
			pendingFetch = null;
		});
		return pendingFetch;
	}
	function warmUpWbiKeys(originalFetch) {
		ensureWbiKeys(originalFetch);
	}
	var mixinKeyEncTab = [
		46,
		47,
		18,
		2,
		53,
		8,
		23,
		32,
		15,
		50,
		10,
		31,
		58,
		3,
		45,
		35,
		27,
		43,
		5,
		49,
		33,
		9,
		42,
		19,
		29,
		28,
		14,
		39,
		12,
		38,
		41,
		13,
		37,
		48,
		7,
		16,
		24,
		55,
		40,
		61,
		26,
		17,
		0,
		1,
		60,
		51,
		30,
		4,
		22,
		25,
		54,
		21,
		56,
		59,
		6,
		63,
		57,
		62,
		11,
		36,
		20,
		34,
		44,
		52
	];
	function getMixinKey(orig) {
		return mixinKeyEncTab.map((n) => orig[n]).join("").slice(0, 32);
	}
	function md5(input) {
		const rotateLeft = (value, shift) => value << shift | value >>> 32 - shift;
		const addUnsigned = (left, right) => left + right >>> 0;
		const utf8Encode = (str) => {
			const bytes = [];
			for (let i = 0; i < str.length; i++) {
				let code = str.charCodeAt(i);
				if (code < 128) bytes.push(code);
				else if (code < 2048) bytes.push(code >> 6 | 192, code & 63 | 128);
				else if ((code & 64512) === 55296 && i + 1 < str.length && (str.charCodeAt(i + 1) & 64512) === 56320) {
					code = 65536 + ((code & 1023) << 10) + (str.charCodeAt(++i) & 1023);
					bytes.push(code >> 18 | 240, code >> 12 & 63 | 128, code >> 6 & 63 | 128, code & 63 | 128);
				} else bytes.push(code >> 12 | 224, code >> 6 & 63 | 128, code & 63 | 128);
			}
			return bytes;
		};
		const bytes = utf8Encode(input);
		const bitLength = bytes.length * 8;
		bytes.push(128);
		while (bytes.length % 64 !== 56) bytes.push(0);
		for (let i = 0; i < 8; i++) bytes.push(Math.floor(bitLength / 2 ** (8 * i)) % 256);
		const shiftTable = [
			7,
			12,
			17,
			22,
			7,
			12,
			17,
			22,
			7,
			12,
			17,
			22,
			7,
			12,
			17,
			22,
			5,
			9,
			14,
			20,
			5,
			9,
			14,
			20,
			5,
			9,
			14,
			20,
			5,
			9,
			14,
			20,
			4,
			11,
			16,
			23,
			4,
			11,
			16,
			23,
			4,
			11,
			16,
			23,
			4,
			11,
			16,
			23,
			6,
			10,
			15,
			21,
			6,
			10,
			15,
			21,
			6,
			10,
			15,
			21,
			6,
			10,
			15,
			21
		];
		const constants = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
		let a0 = 1732584193;
		let b0 = 4023233417;
		let c0 = 2562383102;
		let d0 = 271733878;
		const toWords = (chunk) => {
			const words = [];
			for (let i = 0; i < 64; i += 4) words.push((chunk[i] | chunk[i + 1] << 8 | chunk[i + 2] << 16 | chunk[i + 3] << 24) >>> 0);
			return words;
		};
		for (let offset = 0; offset < bytes.length; offset += 64) {
			const message = toWords(bytes.slice(offset, offset + 64));
			let a = a0;
			let b = b0;
			let c = c0;
			let d = d0;
			for (let i = 0; i < 64; i++) {
				let f;
				let g;
				if (i < 16) {
					f = b & c | ~b & d;
					g = i;
				} else if (i < 32) {
					f = d & b | ~d & c;
					g = (5 * i + 1) % 16;
				} else if (i < 48) {
					f = b ^ c ^ d;
					g = (3 * i + 5) % 16;
				} else {
					f = c ^ (b | ~d);
					g = 7 * i % 16;
				}
				f = f + a + constants[i] + message[g] >>> 0;
				const temp = d;
				d = c;
				c = b;
				b = b + rotateLeft(f, shiftTable[i]) >>> 0;
				a = temp;
			}
			a0 = addUnsigned(a0, a);
			b0 = addUnsigned(b0, b);
			c0 = addUnsigned(c0, c);
			d0 = addUnsigned(d0, d);
		}
		const toLittleEndianHex = (value) => [
			0,
			8,
			16,
			24
		].map((shift) => (value >> shift & 255).toString(16).padStart(2, "0")).join("");
		return toLittleEndianHex(a0) + toLittleEndianHex(b0) + toLittleEndianHex(c0) + toLittleEndianHex(d0);
	}
	function encWbi(params, imgKey, subKey) {
		const mixinKey = getMixinKey(imgKey + subKey);
		const currTime = Math.round(Date.now() / 1e3);
		const chrFilter = /[!'()*]/g;
		Object.assign(params, { wts: currTime });
		const query = Object.keys(params).sort().map((key) => {
			const value = params[key].toString().replace(chrFilter, "");
			return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
		}).join("&");
		return `${query}&w_rid=${md5(query + mixinKey)}`;
	}
	var SEARCH_API_PATHS = ["/x/web-interface/wbi/search/all/v2", "/x/web-interface/wbi/search/type"];
	function isSearchApi(url) {
		return SEARCH_API_PATHS.some((path) => url.includes(path));
	}
	function getCookie(name) {
		const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
		return match ? decodeURIComponent(match[1]) : null;
	}
	function normalizeUrl(rawUrl) {
		return rawUrl.startsWith("//") ? location.protocol + rawUrl : rawUrl;
	}
	function addDeviceParams(url) {
		const buvid3 = getCookie("buvid3");
		const buvid4 = getCookie("buvid4");
		if (buvid3) url.searchParams.set("buvid3", buvid3);
		if (buvid4) url.searchParams.set("buvid4", buvid4);
	}
	function resignUrl(url, keys) {
		url.searchParams.delete("w_rid");
		url.searchParams.delete("wts");
		const params = {};
		url.searchParams.forEach((value, key) => {
			params[key] = value;
		});
		const query = encWbi(params, keys.imgKey, keys.subKey);
		return `${url.origin}${url.pathname}?${query}`;
	}
	function buildAnonymousUrlSync(rawUrl, keys) {
		try {
			const url = new URL(normalizeUrl(rawUrl));
			addDeviceParams(url);
			return resignUrl(url, keys);
		} catch {
			return null;
		}
	}
	async function buildAnonymousUrl(rawUrl, originalFetch) {
		const keys = await ensureWbiKeys(originalFetch);
		return keys ? buildAnonymousUrlSync(rawUrl, keys) : null;
	}
	var anonXhr = new WeakSet();
	function installInterceptors() {
		if (window.top !== window.self) return;
		const originalFetch = window.fetch.bind(window);
		const originalOpen = XMLHttpRequest.prototype.open;
		const originalSend = XMLHttpRequest.prototype.send;
		warmUpWbiKeys(originalFetch);
		window.fetch = (async (input, init) => {
			const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (typeof rawUrl !== "string" || !isSearchApi(rawUrl)) return originalFetch(input, init);
			if ((input instanceof Request ? input.method : init?.method ?? "GET").toUpperCase() !== "GET") return originalFetch(input, init);
			const anonymousUrl = await buildAnonymousUrl(rawUrl, originalFetch);
			const requestInit = {
				...init ?? {},
				credentials: "omit"
			};
			if (input instanceof Request) return originalFetch(new Request(anonymousUrl ?? input, requestInit));
			return originalFetch(anonymousUrl ?? rawUrl, requestInit);
		});
		XMLHttpRequest.prototype.open = function(method, url, async, user, password) {
			const urlString = typeof url === "string" ? url : url.toString();
			if (urlString && method.toUpperCase() === "GET" && isSearchApi(urlString)) {
				anonXhr.add(this);
				const keys = getCachedKeys();
				if (keys) {
					const anonymousUrl = buildAnonymousUrlSync(urlString, keys);
					if (anonymousUrl) return originalOpen.call(this, method, anonymousUrl, async ?? true, user, password);
				}
			}
			return originalOpen.call(this, method, url, async ?? true, user, password);
		};
		XMLHttpRequest.prototype.send = function(...args) {
			if (anonXhr.has(this)) this.withCredentials = false;
			return originalSend.apply(this, args);
		};
	}
	installInterceptors();
})();
