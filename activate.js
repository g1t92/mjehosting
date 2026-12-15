(() => {
  const invitation = new URLSearchParams(location.hash.slice(1)).get('invite');
  history.replaceState(null, '', location.pathname);
  const form = document.querySelector('form');
  const notice = document.getElementById('notice');
  const [first, second, submit] = form.elements;
  if (!invitation || !/^[0-9a-f]{48,128}$/i.test(invitation)) {
    notice.textContent = 'Open the private link in your staff invitation to continue.';
    return;
  }
  let session;
  form.hidden = false;
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (first.value !== second.value) {
      notice.textContent = 'The passwords do not match.';
      return;
    }
    submit.disabled = true;
    const password = first.value;
    try {
      if (!session) {
        const result = await request('/auth/v1/verify', 'POST',
          {type: 'invite', token_hash: invitation}, false);
        if (!result?.access_token) throw Error();
        session = result.access_token;
      }
      const response = await fetch(MJE_URL + '/auth/v1/user', {
        method: 'PUT',
        headers: {apikey: MJE_KEY, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json'},
        body: JSON.stringify({password}),
      });
      if (!response.ok) throw Error();
      session = null;
      form.reset();
      form.hidden = true;
      notice.textContent = 'Password saved. Sign in with your invited email and new password.';
    } catch {
      notice.textContent = session ? 'Password could not be saved. Try a different password here.' :
        'Could not verify the invitation. It may have expired or already been used. Contact MJE for help.';
      submit.disabled = false;
    }
  };
})();
