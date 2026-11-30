/**
 * 生成 notes-index.json：
 * 从 Obsidian 笔记仓库中筛选出带 #blog 标签的笔记（与旧站 sync-obsidian-notes.mjs 规则一致），
 * 输出元数据索引。正文由前端在浏览器中按需从仓库实时拉取。
 */
import { writeFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const owner = process.env.NOTES_REPO_OWNER ?? 'ZiYyyun';
const repoName = process.env.NOTES_REPO_NAME ?? 'ZiYyun-ObsidianUnivrse';
const branch = process.env.NOTES_REPO_BRANCH ?? 'main';
const token = process.env.GITHUB_TOKEN ?? '';
const outputFile = resolve(root, 'notes-index.json');

const apiBase = `https://api.github.com/repos/${owner}/${repoName}`;
const rawBase = `https://raw.githubusercontent.com/${owner}/${repoName}/${branch}/`;
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.bmp']);
const manifestNames = ['blog_pages.database', 'blog_pages.md', 'blog_pages.base', 'blog_pages', 'blog-pages'];

function apiHeaders() {
	const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'ziyun-notes-index' };
	if (token) headers.Authorization = `Bearer ${token}`;
	return headers;
}

async function fetchJson(url, attempts = 3) {
	for (let i = 0; i < attempts; i++) {
		try {
			const res = await fetch(url, { headers: apiHeaders() });
			if (res.ok) return await res.json();
			if (res.status === 403 || res.status === 429) throw new Error(`API rate limited (${res.status})`);
			if (res.status >= 500) throw new Error(`API ${res.status}`);
			return null;
		} catch (error) {
			if (i === attempts - 1) throw error;
			await new Promise((r) => setTimeout(r, 800 * (i + 1)));
		}
	}
	return null;
}

async function fetchText(url, attempts = 3) {
	for (let i = 0; i < attempts; i++) {
		try {
			const res = await fetch(url);
			if (res.ok) return await res.text();
			if (res.status === 404) return null;
			throw new Error(`HTTP ${res.status}`);
		} catch (error) {
			if (i === attempts - 1) throw error;
			await new Promise((r) => setTimeout(r, 500 * (i + 1)));
		}
	}
	return null;
}

function encodePath(path) {
	return path.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

function normalizePath(value) {
	return value.replaceAll('\\', '/').replace(/^\/+/, '').trim();
}

function stripMdExtension(value) {
	return value.replace(/\.md$/i, '');
}

function parseFrontmatter(content) {
	if (!content.startsWith('---')) return { frontmatter: '', body: content };
	const match = content.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
	if (!match) return { frontmatter: '', body: content };
	return { frontmatter: match[1], body: content.slice(match[0].length) };
}

function unquote(value) {
	const trimmed = value.trim();
	if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
		return trimmed.slice(1, -1).replace(/''/g, "'");
	}
	return trimmed;
}

function parseFrontmatterFields(frontmatter) {
	const fields = {};
	if (!frontmatter) return fields;
	let currentKey = null;
	for (const line of frontmatter.split(/\r?\n/)) {
		const pair = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
		if (pair) {
			currentKey = pair[1].toLowerCase();
			const raw = pair[2].trim();
			if (raw.startsWith('[') && raw.endsWith(']')) {
				fields[currentKey] = raw
					.slice(1, -1)
					.split(',')
					.map((item) => unquote(item))
					.filter(Boolean);
			} else if (raw === '') {
				fields[currentKey] = [];
			} else {
				fields[currentKey] = unquote(raw);
			}
			continue;
		}
		const item = line.match(/^\s*-\s+(.*)$/);
		if (item && currentKey) {
			if (!Array.isArray(fields[currentKey])) fields[currentKey] = [];
			fields[currentKey].push(unquote(item[1]));
		}
	}
	return fields;
}

function isTagOnlyLine(line) {
	return /^#[\p{Letter}\p{Number}_/-]+(?:\s+#[\p{Letter}\p{Number}_/-]+)*$/u.test(line.trim());
}

function extractObsidianTags(body) {
	const tags = new Set();
	let inFence = false;
	for (const line of body.split(/\r?\n/)) {
		if (line.trim().startsWith('```')) {
			inFence = !inFence;
			continue;
		}
		if (inFence || !isTagOnlyLine(line)) continue;
		for (const match of line.trim().matchAll(/#([\p{Letter}\p{Number}_/-]+)/gu)) {
			const tag = match[1].trim();
			if (tag && tag.toLowerCase() !== 'blog') tags.add(tag);
		}
	}
	return [...tags];
}

function fileHasTag(parsed, tag) {
	const bareTag = tag.replace(/^#/, '');
	const escaped = bareTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const tagPattern = new RegExp(`(^|\\s)#${escaped}(?=\\s|$)`, 'm');
	const yamlTagPattern = new RegExp(`(^|[\\s\\[,-])#?${escaped}(?=$|[\\s\\],])`, 'm');
	return tagPattern.test(parsed.body) || (parsed.frontmatter ? yamlTagPattern.test(parsed.frontmatter) : false);
}

function parseBaseTags(content) {
	const tags = new Set();
	const tagPattern = /file\.tags\.contains\((["'])(#?[^"']+)\1\)/g;
	let match;
	while ((match = tagPattern.exec(content)) !== null) {
		tags.add(match[2].replace(/^#/, '').trim());
	}
	return [...tags].filter(Boolean);
}

function parseManifestEntries(content) {
	const entries = new Set();
	const wikiLinkPattern = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
	let match;
	while ((match = wikiLinkPattern.exec(content)) !== null) {
		entries.add(normalizePath(match[1]));
	}
	for (const rawLine of content.split(/\r?\n/)) {
		const line = rawLine
			.replace(/^\s*[-*]\s+/, '')
			.replace(/^\s*\d+\.\s+/, '')
			.trim();
		if (!line || line.startsWith('#') || line.startsWith('//')) continue;
		if (line.includes('[[')) continue;
		const markdownLink = line.match(/\[[^\]]+\]\(([^)]+\.md)\)/i);
		const value = markdownLink?.[1] ?? line;
		if (value.endsWith('.md') || value.includes('/')) entries.add(normalizePath(value));
	}
	return [...entries];
}

function slugify(value) {
	return normalizePath(value)
		.replace(/\.md$/i, '')
		.split('/')
		.filter(Boolean)
		.map((part) =>
			part
				.normalize('NFKD')
				.replace(/[^\p{Letter}\p{Number}]+/gu, '-')
				.replace(/^-+|-+$/g, '')
				.toLowerCase(),
		)
		.filter(Boolean)
		.join('--');
}

function plainText(body) {
	const withoutTags = body
		.split(/\r?\n/)
		.filter((line) => !isTagOnlyLine(line))
		.join('\n');
	return withoutTags
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/%%[\s\S]*?%%/g, ' ')
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/!\[\[[^\]]*\]\]/g, ' ')
		.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
		.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => alias || String(target).split('/').pop())
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
		.replace(/^\s*>\s*\[![^\]]+\][+-]?\s*/gm, '')
		.replace(/^#{1,6}\s+/gm, '')
		.replace(/^\s*-{3,}\s*$/gm, ' ')
		.replace(/https?:\/\/\S+/g, ' ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/[*_`>~|\[\]]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function readingMinutes(body) {
	const text = plainText(body);
	const cjk = (text.match(/[\u3400-\u9fff]/g) ?? []).length;
	const words = (text.replace(/[\u3400-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) ?? []).length;
	return Math.max(1, Math.round(cjk / 350 + words / 220));
}

async function fetchLastCommitDate(path, fallback) {
	try {
		const data = await fetchJson(`${apiBase}/commits?path=${encodeURIComponent(path)}&per_page=1`);
		if (Array.isArray(data) && data.length) {
			const date = data[0]?.commit?.committer?.date ?? data[0]?.commit?.author?.date;
			if (date) return date.slice(0, 10);
		}
	} catch (error) {
		console.warn(`Commit date unavailable for ${path}: ${error.message}`);
	}
	return fallback;
}

async function main() {
	console.log(`Reading ${owner}/${repoName}@${branch} ...`);
	const treeData = await fetchJson(`${apiBase}/git/trees/${branch}?recursive=1`);
	if (!treeData || !Array.isArray(treeData.tree)) throw new Error('无法读取笔记仓库文件树');
	if (treeData.truncated) console.warn('Warning: repository tree is truncated; some files may be missing.');

	const blobs = treeData.tree.filter((item) => item.type === 'blob');
	const markdown = blobs.filter((item) => /\.md$/i.test(item.path) && !item.path.startsWith('.obsidian/'));
	const assets = blobs
		.filter((item) => imageExtensions.has(extname(item.path).toLowerCase()) && (item.size ?? 0) <= 8 * 1024 * 1024)
		.map((item) => ({ path: item.path, name: basename(item.path) }));

	const manifest = blobs
		.filter((item) => manifestNames.includes(basename(item.path).toLowerCase().replace(/\.[^.]+$/, '')))
		.sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];

	let baseTags = ['blog'];
	let manifestEntries = [];
	if (manifest) {
		const content = await fetchText(rawBase + encodePath(manifest.path));
		if (content) {
			baseTags = parseBaseTags(content);
			manifestEntries = parseManifestEntries(content);
			if (!baseTags.length && !manifestEntries.length) baseTags = ['blog'];
			console.log(`Manifest: ${manifest.path} (tags: ${baseTags.join(', ') || '-'}; entries: ${manifestEntries.length})`);
		}
	} else {
		console.warn('No publish manifest found; falling back to #blog tags.');
	}

	const noteIndex = new Map();
	const noteByName = new Map();
	for (const item of markdown) {
		noteIndex.set(item.path.toLowerCase(), item);
		noteIndex.set(stripMdExtension(item.path).toLowerCase(), item);
		const name = basename(item.path, extname(item.path)).toLowerCase();
		noteByName.set(name, [...(noteByName.get(name) ?? []), item]);
	}

	const resolvedEntries = [];
	for (const entry of manifestEntries) {
		const normalized = normalizePath(entry);
		const withExtension = normalized.endsWith('.md') ? normalized : `${normalized}.md`;
		const exact = noteIndex.get(normalized.toLowerCase()) ?? noteIndex.get(withExtension.toLowerCase());
		if (exact) {
			resolvedEntries.push(exact);
			continue;
		}
		const matches = noteByName.get(stripMdExtension(basename(normalized)).toLowerCase()) ?? [];
		if (matches.length === 1) resolvedEntries.push(matches[0]);
		else console.warn(`Skipped unresolved manifest entry: ${entry}`);
	}

	const selected = new Map(resolvedEntries.map((item) => [item.path, item]));
	const bodyCache = new Map();

	async function getBody(item) {
		if (bodyCache.has(item.path)) return bodyCache.get(item.path);
		const text = await fetchText(rawBase + encodePath(item.path));
		if (text === null) return null;
		const parsed = parseFrontmatter(text);
		const record = { ...parsed, raw: text, fields: parseFrontmatterFields(parsed.frontmatter) };
		bodyCache.set(item.path, record);
		return record;
	}

	const candidates = markdown.filter((item) => (item.size ?? 0) <= 512 * 1024);
	let cursor = 0;
	const concurrency = 8;
	async function worker() {
		while (cursor < candidates.length) {
			const item = candidates[cursor++];
			if (selected.has(item.path)) continue;
			try {
				const parsed = await getBody(item);
				if (!parsed) continue;
				if (baseTags.some((tag) => fileHasTag(parsed, tag))) selected.set(item.path, item);
			} catch (error) {
				console.warn(`Failed to inspect ${item.path}: ${error.message}`);
			}
		}
	}
	await Promise.all(Array.from({ length: concurrency }, worker));

	console.log(`Selected ${selected.size} note(s).`);

	let headCommit = null;
	try {
		headCommit = await fetchJson(`${apiBase}/commits?per_page=1`);
	} catch (error) {
		console.warn(`Head commit unavailable: ${error.message}`);
	}
	const fallbackDate = (headCommit?.[0]?.commit?.committer?.date ?? new Date().toISOString()).slice(0, 10);

	const notes = [];
	for (const item of selected.values()) {
		const parsed = await getBody(item);
		if (!parsed) continue;
		const fields = parsed.fields;
		const nameTitle = basename(item.path, extname(item.path));
		const title =
			(typeof fields.title === 'string' && fields.title.trim()) ||
			(typeof fields.name === 'string' && fields.name.trim()) ||
			nameTitle;
		const explicitDate = [fields.pubdate, fields.date, fields.created, fields.updated, fields.published]
			.flat()
			.find((value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value));
		const date = explicitDate ? explicitDate.slice(0, 10) : await fetchLastCommitDate(item.path, fallbackDate);
		const frontTags = Array.isArray(fields.tags)
			? fields.tags
			: typeof fields.tags === 'string'
				? fields.tags.split(/[,\s]+/)
				: [];
		const tags = [...new Set([...frontTags, ...extractObsidianTags(parsed.body)].map((t) => String(t).replace(/^#/, '').trim()))]
			.filter((t) => t && t.toLowerCase() !== 'blog');
		const text = plainText(parsed.body);
		const description =
			(typeof fields.description === 'string' && fields.description.trim()) ||
			(typeof fields.summary === 'string' && fields.summary.trim()) ||
			(text.slice(0, 110) + (text.length > 110 ? '…' : ''));
		notes.push({
			path: item.path,
			slug: slugify(item.path),
			title,
			description,
			date,
			tags,
			readingMinutes: readingMinutes(parsed.body),
		});
	}

	notes.sort((a, b) => (a.date === b.date ? a.title.localeCompare(b.title, 'zh') : a.date < b.date ? 1 : -1));

	const assetMap = {};
	for (const asset of assets) assetMap[asset.name.toLowerCase()] = asset.path;

	const payload = {
		generatedAt: new Date().toISOString(),
		repo: { owner, name: repoName, branch },
		count: notes.length,
		notes,
		assets: assetMap,
	};

	writeFileSync(outputFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');
	console.log(`Wrote ${notes.length} note(s) to ${outputFile}`);
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
