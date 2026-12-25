// A página pública na raiz não exibe a animação de abertura do aplicativo:
// a manchete precisa pintar de imediato. O splash continua nas rotas do
// aplicativo e na abertura pelo aplicativo Android (?origem=app-android),
// bem como nos retornos de autenticação.
(function () {
  var search = window.location.search || '';
  var hash = window.location.hash || '';
  var isAppSession = /[?&]origem=app-android(?:&|$)/.test(search);
  var hasAuthMarkers = /(access_token|refresh_token|error_code|error_description)/.test(search + hash);
  if (window.location.pathname === '/' && !isAppSession && !hasAuthMarkers) {
    document.documentElement.classList.add('landing-no-splash');
  }
})();
