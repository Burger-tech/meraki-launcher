// First-run consent prompt and the "share anonymous data" control in Game settings.
async function showConsent() {
  const t = await M.getTelemetry();
  $('#consentSample').textContent = JSON.stringify(t.sample, null, 2);
  $('#consent').classList.remove('hidden');
  $('#consentYes').focus();
}
async function answerConsent(yes) {
  await M.setTelemetry(yes);
  $('#consent').classList.add('hidden');
  toast(yes ? 'Thanks! Anonymous performance data will be shared after play sessions.' : 'Got it. Nothing will be shared.', 5000);
  if (!$('#view-settings').classList.contains('hidden')) renderTelemetryControl();
}
$('#consentYes').onclick = () => answerConsent(true);
$('#consentNo').onclick = () => answerConsent(false);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#consent').classList.contains('hidden')) answerConsent(false); });

// Ask once, shortly after the first start (not over a loading screen).
M.getTelemetry().then((t) => { if (!t.asked) setTimeout(showConsent, 900); }).catch(() => {});

// Settings → Launcher: switch + status, appended after the settings form renders.
async function renderTelemetryControl() {
  const t = await M.getTelemetry();
  let box = $('#telemetryBox');
  if (!box) {
    box = document.createElement('fieldset'); box.id = 'telemetryBox';
    $('#settingsForm').after(box);
  }
  const status = !t.enabled ? 'Off. Nothing is recorded.'
    : t.configured ? `On. ${t.queued ? `${t.queued} report${t.queued > 1 ? 's' : ''} waiting to send.` : 'All reports sent.'}`
    : `On. ${t.queued} report${t.queued === 1 ? '' : 's'} saved on this PC. They will be sent when the Meraki server goes live.`;
  box.className = 'settings-extra';
  box.innerHTML = `<legend>Privacy</legend>
    <label class="field switch-row" for="tmSwitch"><span><div class="f-label"><label for="tmSwitch">Share anonymous performance data</label></div>
      <div class="f-hint">${status}</div></span><input type="checkbox" class="switch" id="tmSwitch" ${t.enabled ? 'checked' : ''}/></label>
    <div class="field"><button type="button" class="link small" id="tmWhat">What gets shared?</button></div>`;
  $('#tmSwitch').onchange = async (e) => { await M.setTelemetry(e.target.checked); renderTelemetryControl(); toast(e.target.checked ? 'Sharing on' : 'Sharing off. Unsent reports deleted.'); };
  $('#tmWhat').onclick = showConsent;
}
document.querySelector('.nav[data-view="settings"]').addEventListener('click', () => setTimeout(renderTelemetryControl, 0));
