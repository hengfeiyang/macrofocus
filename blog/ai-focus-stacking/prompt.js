const art = document.getElementById('example-art');
const choices = document.querySelector('.detail-choices');
const detail = document.getElementById('detail');
const promptText = document.getElementById('prompt');
const copyButton = document.getElementById('copy');
const copyStatus = document.querySelector('.copy-status');

const defaultQuestions = {
  hairs: detail.textContent,
  eye: 'Save matching 100% crops of the compound eye so I can compare them. Where do the lines between facets stay crisp, and where do they soften or double?',
  wing: 'Save matching 100% crops of the metallic wing case so I can compare them. Which version keeps the pitted texture sharp without adding a second rim around the highlights?',
};

const questions = { ...defaultQuestions };
for (const button of choices.children) {
  const key = button.dataset.detail;
  if (key && button.dataset.prompt) {
    questions[key] = button.dataset.prompt;
  }
}

const copiedMsg = copyButton.dataset.copied || 'Instruction copied.';
const selectedMsg = copyButton.dataset.selected || 'Text selected. Use Copy to put it on your clipboard.';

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
    if (promptText.innerText === text) copyStatus.textContent = copiedMsg;
  } catch {
    window.getSelection().selectAllChildren(promptText);
    copyStatus.textContent = selectedMsg;
  }
});

choices.hidden = false;
copyButton.hidden = false;
