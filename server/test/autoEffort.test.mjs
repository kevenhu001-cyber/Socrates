import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inferAutoReasoningEffort } from '../src/routes/chat/prepare/autoEffort.js';

const user = (content) => ({ role: 'user', content });
const assistant = (content) => ({ role: 'assistant', content });
const turn = (text, mode = 'chat') =>
  inferAutoReasoningEffort({ messages: [user(text)], mode });

test('explicit complexity cues upgrade to high effort', () => {
  assert.equal(turn('Prove that the square root of 2 is irrational'), 'high');
  assert.equal(turn('证明根号2是无理数'), 'high');
  assert.equal(turn('推导一下麦克斯韦方程组的微分形式'), 'high');
  assert.equal(turn('explain step-by-step why this loop never terminates'), 'high');
  assert.equal(turn('为什么这段代码会报错？'), 'high');
  assert.equal(turn('```js\nconst a =\n``` 这里为什么不行'), 'high');
  assert.equal(turn('求 $\\frac{1}{2} + \\frac{1}{3}$ 的值'), 'high');
});

test('casual acknowledgements in chat mode downgrade to low effort', () => {
  assert.equal(turn('嗯'), 'low');
  assert.equal(turn('好的'), 'low');
  assert.equal(turn('继续'), 'low');
  assert.equal(turn('ok'), 'low');
  assert.equal(turn('thanks!'), 'low');
  assert.equal(turn('你好'), 'low');
  assert.equal(turn('got it'), 'low');
});

test('tutor mode never downgrades even for acknowledgements', () => {
  assert.equal(turn('嗯', 'tutor'), undefined);
  assert.equal(turn('继续', 'tutor'), undefined);
  /* …but upgrades still apply — a hard problem deserves depth either way. */
  assert.equal(turn('证明根号2是无理数', 'tutor'), 'high');
});

test('a short message with an attachment part is not small talk', () => {
  assert.equal(
    inferAutoReasoningEffort({
      messages: [
        user([
          { type: 'text', text: '看看这个' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,x' } },
        ]),
      ],
      mode: 'chat',
    }),
    undefined,
  );
});

test('ordinary questions stay at the provider default', () => {
  assert.equal(turn('什么是量子纠缠？'), undefined);
  assert.equal(turn('黎曼猜想成立吗'), undefined);
  assert.equal(turn('帮我总结这篇文章的主要内容，大约三百字左右就好'), undefined);
  assert.equal(turn('How do I center a div?'), undefined);
});

test('missing or empty user text infers nothing', () => {
  assert.equal(inferAutoReasoningEffort({ messages: [], mode: 'chat' }), undefined);
  assert.equal(turn('   '), undefined);
});

test('an acknowledgement following complex work is not small talk', () => {
  const offer = assistant('这是勾股定理。要不要我逐步推导一遍证明过程？');
  assert.equal(inferAutoReasoningEffort({ messages: [offer, user('好的')], mode: 'chat' }), undefined);
  assert.equal(inferAutoReasoningEffort({ messages: [assistant('Sure — would you like me to prove it step by step?'), user('yes')], mode: 'chat' }), undefined);
  /* Small talk after small talk still downgrades. */
  assert.equal(inferAutoReasoningEffort({ messages: [assistant('不客气！'), user('谢谢')], mode: 'chat' }), 'low');
});

test('attachment filenames are not user intent', () => {
  const pointer = '[Attached file: "Proof of Address.pdf" (application/pdf, 1024 bytes) — fileId: abc. Call read_attachment with this fileId to read its contents.]';
  assert.equal(turn(`帮我总结一下这份文件\n\n${pointer}`), undefined);
  /* The filename may not trigger it, but the user's own words still can. */
  assert.equal(turn(`推导一下这份文件里的公式\n\n${pointer}`), 'high');
});

test('a casual word carrying a file is not small talk', () => {
  const pointer = '[Attached file: "notes.pdf" (application/pdf, 1024 bytes) — fileId: abc. Call read_attachment with this fileId to read its contents.]';
  assert.equal(turn(`继续\n\n${pointer}`), undefined);
});
