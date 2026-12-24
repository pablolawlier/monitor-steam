// Os cards são desenhados em canvas, que não pede fonte sozinho: sem isto o
// primeiro card sairia com a fonte do sistema.
for (const font of ["900 40px Archivo", "600 40px Archivo", "700 40px 'IBM Plex Mono'", "600 40px 'IBM Plex Mono'"]) {
  void document.fonts.load(font);
}
