import { Router } from 'express';
import scrapeRouter from './scrape.js';
import batchRouter from './batch.js';
import crawlRouter from './crawl.js';
import searchRouter from './search.js';

// Authenticated routes only (health is registered separately in index.ts)
const router = Router();

router.use('/scrape', scrapeRouter);
router.use('/batch', batchRouter);
router.use('/crawl', crawlRouter);
router.use('/search', searchRouter);

export default router;
