// As rotas públicas não exibem a animação de abertura do aplicativo: a
// página pública na raiz, o cartão de selos do cliente (/selos/<token>) e
// o agendamento da barbearia (/book/<slug>, /book e /agendar) precisam
// pintar de imediato, com a cara da barbearia. A abertura continua nas
// rotas do aplicativo, na abertura pelo aplicativo Android
// (?origem=app-android) e nos retornos de autenticação.
(function () {
  var pathname = window.location.pathname || '/';
  var search = window.location.search || '';
  var hash = window.location.hash || '';
  var isAppSession = /[?&]origem=app-android(?:&|$)/.test(search);
  var hasAuthMarkers = /(access_token|refresh_token|error_code|error_description)/.test(search + hash);
  var isPublicRoute =
    pathname === '/' ||
    pathname === '/book' ||
    pathname === '/agendar' ||
    pathname.indexOf('/book/') === 0 ||
    pathname.indexOf('/selos/') === 0;
  if (isPublicRoute && !isAppSession && !hasAuthMarkers) {
    document.documentElement.classList.add('landing-no-splash');
  }
})();
