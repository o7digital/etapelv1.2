const excludedCatalogSlugs = new Set([
  'catalogo-tecnologia-de-filtros-y-aire-comprimido-prevost',
  'catalogo-bolsa',
  'catalogo-piso',
  'catalogo-filtro-techo',
]);

export const isCatalogProductVisible = product =>
  product.catalogVisible !== false && !excludedCatalogSlugs.has(product.slug);

export const denairCompressor = {
  slug: 'catalogo-compresor-de-tornillo-denair-con-secador-integrado',
  familySlug: 'compresores-y-linea-de-aire-comprimido',
  url: 'https://es.denair.net/VSD_air_compressor/standard_VSD_air_compressor.html',
  image: '/images/products/client-catalog/denair-vsd-estandar.webp',
  diagram: '/images/products/client-catalog/denair-vsd-schema.jpg',
  subline: 'Compresor VSD estándar',
  sublineEn: 'Standard VSD compressor',
  powerLabel: 'Caballaje: 15, 20 y 25 HP',
  powerLabelEn: 'Power: 15, 20 and 25 HP',
};

export const prevostAirNetwork = {
  slug: 'catalogo-redes-aire-comprimido',
  familySlug: 'compresores-y-linea-de-aire-comprimido',
  line: 'Líneas de aire comprimido',
  bannerId: 'prevost-red-aire-comprimido',
  image: '/images/products/client-catalog/prevost-red-aire-comprimido.jpg',
};

export const hasPrevostQuoteBanner = product =>
  product.slug === prevostAirNetwork.slug && product.image === prevostAirNetwork.image;

const boothGroups = [
  { slug: 'catalogo-cabinas-de-pintura-usi-italia', brand: 'usi italia', sectionId: 'modelos-usi' },
  { slug: 'catalogo-cabinas-de-pintura-millibar', brand: 'millibar', sectionId: 'modelos-millibar' },
];

export const boothModelsId = product => boothGroups.find(group => group.slug === product.slug)?.sectionId;

const boothGroupForModel = product => boothGroups.find(group =>
  product.slug !== group.slug && product.brand.trim().toLowerCase() === group.brand && (
    product.catalogParentSlug === group.slug ||
    (product.catalogLine || product.interest || product.category) === 'Cabinas de pintura'
  )
);

export function topLevelCatalogProducts(products) {
  const visible = products.filter(isCatalogProductVisible);
  const visibleSlugs = new Set(visible.map(product => product.slug));
  return visible.filter(product => !visibleSlugs.has(boothGroupForModel(product)?.slug));
}

export function relatedCatalogProducts(product, products) {
  const candidates = products.filter(item => item.slug !== product.slug && isCatalogProductVisible(item));
  if (boothModelsId(product)) {
    return candidates.filter(item => boothGroupForModel(item)?.slug === product.slug);
  }
  const overview = ['catalogo-scanner', 'catalogo-rampas-y-elevadores-eae'].includes(product.slug);
  return candidates
    .filter(item => overview ? item.catalogLine === product.catalogLine : item.familySlug === product.familySlug)
    .sort((a, b) => Number(b.catalogLine === product.catalogLine) - Number(a.catalogLine === product.catalogLine))
    .slice(0, overview ? 12 : 4);
}
