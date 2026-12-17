import test from 'node:test';
import assert from 'node:assert/strict';
import { localCatalogProducts } from '../src/data/products.ts';
import { catalogLinesForFamily, catalogLinesForProduct } from '../src/data/catalogHierarchy.ts';
import { validateRecord } from '../cms/model.mjs';
import { workbookAdditionalProducts, workbookProductPatches } from '../src/data/workbookProducts.ts';
import { localProductFamilies } from '../src/data/productLines.ts';
import { denairCompressor } from '../src/lib/catalogPresentation.mjs';

test('red workbook references have individual product pages in their intended families', () => {
  const rows = [
    ['03.5657', 'pintura'], ['03.5117', 'pintura'], ['03.5663', 'pintura'], ['03.5658', 'pintura'], ['03.5676C', 'pintura'],
    ['085855', 'cargadores-y-arrancadores-de-baterias'], ['025738', 'cargadores-y-arrancadores-de-baterias'],
    ['076686', 'cargadores-y-arrancadores-de-baterias'], ['079823', 'cargadores-y-arrancadores-de-baterias'],
    ['EEWA712TH3', 'mecanica'], ['EAEEE-C10M', 'mecanica'], ['EAEEE-F10M', 'mecanica'],
    ['EAEEE-62BE-42T', 'mecanica'], ['EAEEE-62CE-42T', 'mecanica'], ['EAE791110998', 'mecanica'], ['EAEMLH10', 'mecanica']
  ];
  for (const [ref, family] of rows) {
    const matches = localCatalogProducts.filter(p => p.specs.some(s => s.value === ref));
    assert.equal(matches.length, 1, `Expected one product for workbook reference ${ref}`);
    assert.equal(matches[0].familySlug, family, ref);
  }
  for (const model of ['8200', '7100', '8100', '3200', '4200']) {
    const product = localCatalogProducts.find(p => p.name === `SUN PDL ${model}`);
    assert.equal(product?.catalogLine, 'Escáner');
    assert.ok(product.specs.length >= 4);
  }
  assert.equal(new Set(localCatalogProducts.map(p => p.slug)).size, localCatalogProducts.length);
});

test('starter navigation leads to products and ADAS uses the workbook brand', () => {
  const starters = catalogLinesForFamily('cargadores-y-arrancadores-de-baterias').find(l => l.name === 'Arrancadores');
  assert.ok(starters && !starters.contactOnly);
  assert.equal(localCatalogProducts.find(p => p.slug === 'catalogo-startium-480e-12-24-v').catalogLine, 'Arrancadores');
  assert.equal(localCatalogProducts.find(p => p.slug === 'catalogo-gys-085855').catalogLine, 'Arrancadores');
  const adas = localCatalogProducts.find(p => p.slug === 'catalogo-ez-adas-recalibration-system');
  assert.equal(adas.brand, 'Car-O-Liner');
  assert.ok(adas.downloads.some(d => typeof d === 'object' && d.url.includes('36537-EZ-ADAS')));
});

test('linked GYS battery products also appear under Cargadores with a single product record each', () => {
  const batteryProducts = localCatalogProducts.filter(p => p.familySlug === 'cargadores-y-arrancadores-de-baterias');
  const chargers = batteryProducts.filter(p => catalogLinesForProduct(p).includes('Cargadores'));
  assert.equal(chargers.length, 3);
  for (const [reference, primaryLine] of [['026483', 'Arrancadores'], ['088306', 'Probadores de baterías']]) {
    const matches = batteryProducts.filter(p => p.specs.some(s => s.value === reference));
    assert.equal(matches.length, 1, reference);
    assert.equal(matches[0].catalogLine, primaryLine);
    assert.deepEqual(catalogLinesForProduct(matches[0]), [primaryLine, 'Cargadores']);
    assert.ok(chargers.includes(matches[0]));
  }
});

test('compressed-air products have their own family and keep their existing product URLs', () => {
  const slug = 'compresores-y-linea-de-aire-comprimido';
  const family = localProductFamilies.find(f => f.slug === slug);
  assert.ok(family);
  assert.deepEqual(catalogLinesForFamily(slug).map(l => l.name), ['Líneas de aire comprimido', 'Compresores Denair']);
  assert.deepEqual(localCatalogProducts.filter(p => p.familySlug === slug).map(p => p.slug).sort(), [
    'catalogo-compresor-de-tornillo-denair-con-secador-integrado',
    'catalogo-redes-aire-comprimido',
  ]);
  const compressor = localCatalogProducts.find(p => p.familySlug === slug && p.brand === 'Denair');
  const compressorLine = catalogLinesForFamily(slug).find(l => l.name === compressor.catalogLine);
  assert.equal(compressor.image, family.image);
  assert.equal(compressor.gallery[0], compressor.image);
  assert.equal(compressor.sourceUrl, denairCompressor.url);
  assert.equal(compressorLine.externalHref, undefined);
  assert.deepEqual(compressor.downloads, []);
  assert.equal(compressor.catalogSubline, compressorLine.sublines[0].name);
  assert.ok(compressor.specs.some(spec => spec.value === '7.5–13 bar (109–189 psig)'));
  assert.doesNotThrow(() => validateRecord('etapel_products', { payload: compressor, status: 'published', sort: 0 }, null));
  assert.ok(localCatalogProducts.filter(p => p.familySlug === 'cargadores-y-arrancadores-de-baterias').every(p => p.catalogSection === 'Baterías'));
  assert.deepEqual(catalogLinesForFamily('cargadores-y-arrancadores-de-baterias').map(l => l.name), ['Cargadores', 'Arrancadores', 'Probadores de baterías']);
  assert.doesNotThrow(() => validateRecord('etapel_families', { payload: family, status: 'published', sort: 0 }, null));
});

test('GYS 057449 is the third body-straightening accessory with its own model and manufacturer documentation', () => {
  const accessories = localCatalogProducts.filter(p => p.familySlug === 'enderezado-de-carroceria' && p.catalogLine === 'Accesorios Car-O-Liner');
  assert.equal(accessories.length, 3);
  const product = accessories.find(p => p.slug === 'catalogo-gys-057449');
  assert.equal(product?.brand, 'GYS');
  assert.equal(product.catalogSubline, 'GYS 10T PRO');
  assert.ok(product.specs.some(s => s.label === 'Referencia' && s.value === '057449'));
  assert.ok(product.downloads.some(d => typeof d === 'object' && d.url === 'https://planet.gys.fr/extranet/fr/document/manual/057449/uk'));
  const line = catalogLinesForFamily('enderezado-de-carroceria').find(l => l.name === product.catalogLine);
  assert.ok(line.sublines.some(s => s.name === product.catalogSubline));
});

test('booth filters include ceiling media without supplier branding and CMS records remain valid', () => {
  const filters = localCatalogProducts.filter(p => p.catalogSubline === 'Filtros para cabina');
  assert.equal(filters.length, 4);
  assert.ok(filters.some(p => /techo/i.test(p.name)));
  for (const p of filters) {
    assert.equal(p.brand, '');
    assert.doesNotMatch(JSON.stringify(p), /speritex/i);
  }
  const changed = new Set([...workbookAdditionalProducts.map(p => p.slug), ...Object.keys(workbookProductPatches)]);
  for (const payload of localCatalogProducts.filter(p => changed.has(p.slug))) {
    assert.doesNotThrow(() => validateRecord('etapel_products', { payload, status: 'published', sort: 0 }, null), payload.slug);
    for (const d of payload.downloads || []) if (typeof d === 'object') assert.doesNotMatch(d.url, /%2520/, payload.slug);
  }
});
