const params = new URLSearchParams(location.search);
document.getElementById('server').textContent = params.get('server') || 'not set';
document.getElementById('retry').addEventListener('click', () => window.slsSetup.retry());
document.getElementById('change').addEventListener('click', () => window.slsSetup.changeServer());
window.addEventListener('online', () => window.slsSetup.retry());
