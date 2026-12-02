export const isCatalogProductVisible = product => product.catalogVisible !== false;
export const isUsiBoothOverview = product => product.slug === 'catalogo-cabinas-de-pintura-usi-italia';

export function relatedCatalogProducts(product, products) {
  const candidates = products.filter(item => item.slug !== product.slug && isCatalogProductVisible(item));
  if (isUsiBoothOverview(product)) {
    const brand = product.brand.trim().toLowerCase();
    const line = product.catalogLine || product.interest || product.category;
    return candidates.filter(item => item.brand.trim().toLowerCase() === brand && (
      item.catalogParentSlug === product.slug || (item.catalogLine || item.interest || item.category) === line
    ));
  }
  const overview = ['catalogo-scanner', 'catalogo-rampas-y-elevadores-eae'].includes(product.slug);
  return candidates
    .filter(item => overview ? item.catalogLine === product.catalogLine : item.familySlug === product.familySlug)
    .sort((a, b) => Number(b.catalogLine === product.catalogLine) - Number(a.catalogLine === product.catalogLine))
    .slice(0, overview ? 12 : 4);
}
