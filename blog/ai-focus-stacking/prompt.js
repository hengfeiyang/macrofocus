const art = document.getElementById('example-art');
const choices = document.querySelector('.detail-choices');
const detail = document.getElementById('detail');
const promptText = document.getElementById('prompt');
const copyButton = document.getElementById('copy');
const copyStatus = document.querySelector('.copy-status');

const questions = {
  hairs: detail.textContent,
  eye: 'Show me matching full-resolution crops of the compound eye. Where do the boundaries between adjacent facets soften or double?',
  wing: 'Show me matching full-resolution crops of the wing case. Which pits keep their texture without a second rim around the highlights?',
};

for (const button of choices.children) {
  button.addEventListener('click', () => {
    const key = button.dataset.detail;
    art.dataset.detail = key;
    detail.textContent = questions[key];
    copyStatus.textContent = '';
    for (const option of choices.children) {
      option.setAttribute('aria-pressed', String(option === button));
    }
  });
}

copyButton.addEventListener('click', async () => {
  const text = promptText.innerText;
  try {
    await navigator.clipboard.writeText(text);
    if (promptText.innerText === text) copyStatus.textContent = 'Prompt copied.';
  } catch {
    window.getSelection().selectAllChildren(promptText);
    copyStatus.textContent = 'Text selected. Use Copy to put it on your clipboard.';
  }
});

choices.hidden = false;
copyButton.hidden = false;
