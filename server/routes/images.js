const express = require('express');
const https = require('https');

const router = express.Router();

// In-memory cache: destination -> { buffer, contentType, timestamp }
const imageCache = new Map();
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

function httpsGet(url) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'TripAI/1.0' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                return httpsGet(res.headers.location).then(resolve).catch(reject);
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`Status ${res.statusCode}`));
            }
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => resolve({
                buffer: Buffer.concat(chunks),
                contentType: res.headers['content-type'] || 'image/jpeg',
                body: null,
            }));
            res.on('error', reject);
        }).on('error', reject);
    });
}

function httpsGetJSON(url) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'TripAI/1.0' } }, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`Status ${res.statusCode}`));
            }
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch (e) { reject(e); }
            });
            res.on('error', reject);
        }).on('error', reject);
    });
}

async function getWikipediaImage(query) {
    // Step 1: Search Wikipedia for the destination
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(query)}&prop=pageimages&format=json&pithumbsize=800&redirects=1`;
    const searchData = await httpsGetJSON(searchUrl);

    const pages = searchData.query?.pages;
    if (!pages) throw new Error('No Wikipedia results');

    const page = Object.values(pages)[0];
    if (!page || page.missing !== undefined) {
        // Try with broader search
        const searchUrl2 = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query + ' city travel')}&format=json&srlimit=1`;
        const searchData2 = await httpsGetJSON(searchUrl2);
        const title = searchData2.query?.search?.[0]?.title;
        if (!title) throw new Error('No results found');

        const pageUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(title)}&prop=pageimages&format=json&pithumbsize=800&redirects=1`;
        const pageData = await httpsGetJSON(pageUrl);
        const p = Object.values(pageData.query?.pages || {})[0];
        if (!p?.thumbnail?.source) throw new Error('No image found');
        return p.thumbnail.source;
    }

    if (!page.thumbnail?.source) throw new Error('No image found');
    return page.thumbnail.source;
}

// GET /api/images/destination?q=Paris&w=600&h=400
router.get('/destination', async (req, res) => {
    try {
        const { q } = req.query;
        if (!q) return res.status(400).json({ error: 'Query parameter "q" is required' });

        const cacheKey = q.trim().toLowerCase();

        // Check cache
        if (imageCache.has(cacheKey)) {
            const cached = imageCache.get(cacheKey);
            if (Date.now() - cached.timestamp < CACHE_TTL) {
                res.set('Content-Type', cached.contentType);
                res.set('Cache-Control', 'public, max-age=86400');
                return res.send(cached.buffer);
            }
            imageCache.delete(cacheKey);
        }

        // Get image URL from Wikipedia
        const imageUrl = await getWikipediaImage(q.trim());

        // Fetch the actual image
        const { buffer, contentType } = await httpsGet(imageUrl);

        // Cache result
        imageCache.set(cacheKey, { buffer, contentType, timestamp: Date.now() });

        // Limit cache size
        if (imageCache.size > 100) {
            const firstKey = imageCache.keys().next().value;
            imageCache.delete(firstKey);
        }

        res.set('Content-Type', contentType);
        res.set('Cache-Control', 'public, max-age=86400');
        res.send(buffer);
    } catch (err) {
        console.error('Image proxy error:', err.message);
        // Return a 1x1 transparent pixel as fallback
        const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
        res.set('Content-Type', 'image/gif');
        res.set('Cache-Control', 'public, max-age=300');
        res.status(200).send(pixel);
    }
});

module.exports = router;
