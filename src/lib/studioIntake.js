// Keep the normal Formspree POST and its redirect, even if the Studio is down.
// Olivia already persists contacts through the Channel Manager.
for (const form of document.querySelectorAll('form[data-studio-form]')) {
  form.addEventListener('submit', () => {
    if (!crypto.randomUUID || !navigator.sendBeacon) return;
    const receipt = document.createElement('input');
    receipt.type = 'hidden';
    receipt.name = 'etapel_id';
    receipt.value = crypto.randomUUID();
    form.querySelector('[name="etapel_id"]')?.remove();
    form.append(receipt);
    const fields = Object.fromEntries(new FormData(form));
    fields.pagina = location.pathname;
    fields.idioma = document.documentElement.lang.split('-')[0];
    navigator.sendBeacon('/api/solicitudes', new Blob([JSON.stringify(fields)], { type:'application/json' }));
  });
}
