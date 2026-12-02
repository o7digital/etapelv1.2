import test from 'node:test';
import assert from 'node:assert/strict';
import {localCatalogProducts} from '../src/data/products.ts';
import {isCatalogProductVisible,relatedCatalogProducts} from '../src/lib/catalogPresentation.mjs';
import {validateRecord} from '../cms/model.mjs';

const overview=localCatalogProducts.find(product=>product.slug==='catalogo-cabinas-de-pintura-usi-italia');

test('the retired generic booth is hidden from catalogues and suggestions while its product record remains available',()=>{
 const retired=localCatalogProducts.find(product=>product.slug==='cabinas-zonas-preparacion');
 assert(retired);
 assert.equal(isCatalogProductVisible(retired),false);
 assert(!relatedCatalogProducts(overview,[overview,retired]).includes(retired));
 assert.equal(isCatalogProductVisible({...overview,catalogVisible:false}),false);
 assert.equal(isCatalogProductVisible(overview),true);
});

test('USI overview includes every visible USI booth and direct USI child once, without a four-card cap or competing brands',()=>{
 const models=['ohmni','master','energo','he','open-booth','chronotech'].map(name=>({...overview,slug:'usi-'+name,catalogParentSlug:overview.slug}));
 const child={...overview,slug:'usi-additional-model',catalogParentSlug:overview.slug,catalogLine:'Nueva tecnología USI'};
 const competitor={...overview,slug:'millibar',brand:'Millibar',catalogParentSlug:overview.slug};
 const prep={...overview,slug:'usi-prep',catalogLine:'Zonas de preparación'};
 const hidden={...models[0],slug:'usi-hidden',catalogVisible:false};
 const products=[overview,...models,child,competitor,prep,hidden];
 assert.deepEqual(relatedCatalogProducts(overview,products).map(product=>product.slug),[...models,child].map(product=>product.slug));
 assert.equal(new Set(relatedCatalogProducts(overview,products).map(product=>product.slug)).size,7);
});

test('CMS product visibility and parent grouping stay valid when products are edited',()=>{
 const payload={...overview,catalogVisible:false,catalogParentSlug:'usi-group'};
 assert.doesNotThrow(()=>validateRecord('etapel_products',{payload,status:'published',sort:0},null));
 for(const invalid of [{catalogVisible:'false'},{catalogParentSlug:'../other'}])assert.throws(()=>validateRecord('etapel_products',{payload:{...payload,...invalid},status:'published',sort:0},null),error=>error.status===400);
});
