import test from 'node:test';
import assert from 'node:assert/strict';
import {pageFacts,parityDifferences} from '../cms/parity.mjs';
import {localizeDocument,extractCopy,currentTranslationOverrides} from '../cms/localize.mjs';
import {processDocument,stableId} from '../cms/content.mjs';
import {pageContext,translationHash} from '../cms/translations.mjs';
import {languagePath} from '../src/lib/languageRoutes.mjs';

const spanish='<html lang="es"><head><title>Producto</title><link rel="canonical" href="https://www.etapel.com/linea-de-producto/productos/sata-adam-x"></head><body><main data-product-detail><h1>38+ años de experiencia</h1><section id="historia"><h2>Nuestra historia</h2></section><div data-highlight-slides><span>Presión de trabajo: 10 bar</span><span>Referencia 12345</span></div><dl><dt>Caudal de aire</dt><dd>150 l/min</dd><dt>Peso</dt><dd>2 kg</dd></dl><picture><source media="(max-width: 767px)" srcset="/mobile.webp"><img src="/_cms/photo.webp" alt="Equipo Etapel"></picture><a href="/documentos/josam.pdf">Manual PDF en español</a><a href="/contacto#formulario-contacto">Cotizar</a><a href="#historia">Nuestra historia</a><a href="tel:+525556895055">55 5689 5055</a><a href="https://wa.me/525570111515">WhatsApp</a><form action="https://formspree.io/f/xeewlkng" method="POST"><label>Marca<input name="marca_cabina" required></label><select name="mantenimiento"><option value="Sí">Sí</option></select><button>Enviar solicitud</button></form><article data-catalog-card data-interest="Compresores" data-subline="SATA" data-search="pintura"><a href="/linea-de-producto/productos/sata-adam-x">Equipo</a></article></main><div data-lang="es" data-error="Intenta de nuevo"></div></body></html>';

test('all five languages retain Spanish sections, complete technical data, CMS images, mobile photos, PDFs, contacts and filter values',()=>{
 const source=pageFacts(spanish,'/linea-de-producto/productos/sata-adam-x');
 for(const locale of ['en','de','it','fr','pt']){
  const dictionary=Object.fromEntries(extractCopy(spanish).map(value=>[value,`${locale}: ${value}`]));
  const missing=new Set();
  const translated=localizeDocument(spanish,'/linea-de-producto/productos/sata-adam-x',locale,dictionary,{missing});
  assert.equal(missing.size,0,locale);
  assert.deepEqual(parityDifferences(source,pageFacts(translated,languagePath('/linea-de-producto/productos/sata-adam-x',locale))),[],locale);
  assert.match(translated,new RegExp(`data-lang="${locale}"`));
  assert.match(translated,/id="history"/);
  assert.match(translated,/href="#history"/);
  assert.match(translated,/value="Sí"/);
 }
});

test('parity rejects abbreviated specifications, stale figures, missing mobile photos, PDF links and broken filter values',()=>{
 const source=pageFacts(spanish);
 for(const [old,value,expected]of [
  ['<dt>Peso</dt><dd>2 kg</dd>','','structure'],
  ['10 bar','30 bar','numbers'],
  ['/mobile.webp','/outdated.webp','media'],
  ['/documentos/josam.pdf','/contacto','links'],
  ['data-interest="Compresores"','data-interest="Mecánica"','filters'],
  ['name="marca_cabina" required','name="marca_cabina"','forms'],
 ])assert(parityDifferences(source,pageFacts(spanish.replace(old,value))).includes(expected),expected);
});

test('each localized CMS field maps directly to its Spanish element, including English',()=>{
 const source=processDocument('<main><h1>Empresa</h1><p>Servicio técnico</p></main>','/quienes-somos',new Map(),{preview:true});
 for(const locale of ['en','de','it','fr','pt']){
  const path=languagePath('/quienes-somos',locale);
  const dictionary=Object.fromEntries(extractCopy(source.preview).map(value=>[value,`${locale} ${value}`]));
  const target=processDocument(localizeDocument(source.preview,'/quienes-somos',locale,dictionary),path,new Map(),{translated:true,preview:true});
  const heading=target.fields.find(row=>row.source===`${locale} Empresa`);
  assert.equal(heading.id,stableId(`${path}:translated:${source.fields.find(row=>row.source==='Empresa').id}`));
  assert.equal(pageContext([...source.fields,...target.fields],'/quienes-somos',locale).elements.get(heading.id),'h1');
 }
});

test('outdated seeded CMS translations cannot replace a new Spanish correction; current reviewed translations remain editable',()=>{
 const spanish={id:'es',locale:'es',page:'/quienes-somos',value:'38 años',status:'published'};
 const fresh={id:'en',page:'/en/about-us',source:'38 years'};
 const stale={...fresh,source:'30 years',value:'Over 38 years'};
 const records=new Map([['es',spanish],['en',stale]]),overrides=new Map([['en',stale.value]]);
 assert.equal(currentTranslationOverrides([fresh],records,overrides,fresh.page).size,0);
 records.set('en',{...stale,translation:{state:'approved',source_scope:spanish.page,source_hash:translationHash([spanish])}});
 assert.equal(currentTranslationOverrides([fresh],records,overrides,fresh.page).get('en'),'Over 38 years');
 records.set('es',{...spanish,value:'39 años'});
 assert.equal(currentTranslationOverrides([fresh],records,overrides,fresh.page).size,0);
 records.set('en',{...fresh,value:'Over 38 years'});
 assert.equal(currentTranslationOverrides([fresh],records,new Map([['en','Over 38 years']]),fresh.page).get('en'),'Over 38 years');
});


test('uploaded CMS photographs use the current Spanish caption before translating accessible image text',()=>{
 const input='<html lang="es"><body><main><img src="/original.webp" alt="Previous caption"></main></body></html>';
 const catalog={'Proudly Mexican 🇲🇽':'Mexican company','Current published caption':'Current English caption'};
 const missing=new Set();
 const result=localizeDocument(input,'/quienes-somos','en',catalog,{missing,mediaTitles:new Map([['/original.webp','Current published caption']])});
 assert.equal(missing.size,0);
 assert.match(result,/alt="Current English caption"/);
 assert.doesNotMatch(result,/Previous caption/);
});
