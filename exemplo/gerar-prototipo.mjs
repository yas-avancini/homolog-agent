// Gera exemplo/prototipo/login.png a partir do login.html (faz o papel do export do Figma).
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
await page.goto(pathToFileURL(path.join(aqui, 'prototipo', 'login.html')).href);
await page.screenshot({ path: path.join(aqui, 'prototipo', 'login.png') });
await browser.close();
console.log('Gerado exemplo/prototipo/login.png');
