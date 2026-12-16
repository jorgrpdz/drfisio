# Panel DrFisio

Panel de afluencia y finanzas de DrFisioterapia. Los datos van cifrados dentro de `index.html`: sin la clave no se pueden leer.

`tools/` tiene los scripts que lo actualizan cada hora (calendario DrFisio y caja en Excel).

## Acceso desde la pantalla de inicio (no cambiar)

Los clientes guardan el panel en su pantalla de inicio. Para que ese acceso no se pierda con las actualizaciones:

- El link es siempre `https://jorgrpdz.github.io/drfisio/`. No cambiar el nombre del repositorio ni de la cuenta, ni mover `index.html`.
- No cambiar `manifest.webmanifest` (id, start_url, scope) ni los nombres de los íconos.
- La clave recordada se guarda en el navegador con el nombre `drf_pw`. No cambiar ese nombre. Si se cambia la clave, el panel la pide una sola vez más.
- Las actualizaciones diarias solo cambian los datos cifrados dentro de `index.html`.
