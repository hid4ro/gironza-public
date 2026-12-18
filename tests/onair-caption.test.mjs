import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'tsx/esm/api';

register();
const { locatePage } = await import('../src/onAirCaption.ts');
const { paginate } = await import('../src/components/OnAirStage.tsx');
const { captionText } = await import('../src/onAirQueue.ts');

const squash = text => text.replace(/\s+/g, '');
const pick = (rendered, pages, index) => {
  const found = locatePage(rendered, pages, index);
  return found && rendered.slice(found[0], found[0] + found[1]);
};

test('each caption page is found in the transcript text, to the last one', () => {
  const remark = '君の言う「調和」とは何かね。**数学**で書けるのか。\n\nそれとも、*感じる*だけのものか。答えてみたまえ。私は待つ。';
  const pages = paginate(remark, 20);
  assert.ok(pages.length >= 3);
  // The transcript renders the markdown: the marks are gone, the words stay.
  const rendered = squash(remark.replace(/\*+/g, ''));
  pages.forEach((page, index) => assert.equal(pick(rendered, pages, index), squash(page)));
});

test('text the caption keeps but the transcript drops does not push later pages out of place', () => {
  // A link: the caption keeps "[資料](https://…)", the transcript shows only "資料".
  const remark = 'まず[資料](https://example.com/a)を見てほしい。次に、数字を比べよう。最後に、結論を出そう。';
  const pages = paginate(remark, 16);
  const rendered = squash('まず資料を見てほしい。次に、数字を比べよう。最後に、結論を出そう。');
  const last = pages.length - 1;
  assert.equal(pick(rendered, pages, last), squash(pages[last]));
  assert.ok(pick(rendered, pages, 0).startsWith('まず'));
});

test('a page that cannot be found at all is placed after the one before, not before it', () => {
  const pages = ['一つ目の文です。', 'まったく別の文。', '三つ目の文です。'];
  const rendered = squash('一つ目の文です。三つ目の文です。');
  const [start] = locatePage(rendered, pages, 1);
  assert.ok(start >= squash(pages[0]).length);
  assert.equal(pick(rendered, pages, 2), '三つ目の文です。');
  assert.equal(locatePage('', pages, 0), null);
});

test('the caption text and the pages agree on the characters', () => {
  const remark = '長い発言だ。' .repeat(20);
  assert.equal(paginate(remark, 30).map(squash).join(''), squash(captionText(remark)));
});
