export const josamPdfFor = product => product.brand === 'JOSAM'
  ? product.downloads?.find(download => typeof download !== 'string'
    && download.url.startsWith('/documents/josam/') && download.url.endsWith('.pdf'))
  : undefined;
