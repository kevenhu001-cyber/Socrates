import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeKnowledgeMapArgs } from '../src/routes/chat/pipeline/executors/updateKnowledgeMap.ts';

test('knowledge map normalization drops incomplete links instead of failing the whole update', () => {
  const input = {
    nodes: [
      {
        name: '随机试验与样本空间',
        status: 'blank',
        definition: '样本空间是所有可能基本结果的集合。',
        links: [{ target: '随机事件', relation: '包含与对应', why: '事件是样本空间的子集。' }],
      },
      {
        name: '随机事件',
        links: [
          { target: '随机试验与样本空间', relation: '由其子集构成', why: '事件定义在样本空间之上。' },
          { relation: '对应集合运算', why: '缺少目标节点。' },
        ],
      },
    ],
  };
  const normalized = normalizeKnowledgeMapArgs(input);
  assert.equal(normalized?.nodes.length, 2);
  assert.deepEqual(normalized?.nodes[1]?.links, [
    {
      target: '随机试验与样本空间',
      relation: '由其子集构成',
      why: '事件定义在样本空间之上。',
    },
  ]);
});

test('knowledge map normalization trims overlong text and ignores nameless nodes', () => {
  const normalized = normalizeKnowledgeMapArgs({
    nodes: [
      { name: '', definition: 'ignored' },
      { name: '导数', definition: 'x'.repeat(2500), evidence: 'e'.repeat(2000) },
    ],
  });
  assert.equal(normalized?.nodes.length, 1);
  assert.equal(normalized?.nodes[0]?.definition?.length, 2000);
  assert.equal(normalized?.nodes[0]?.evidence?.length, 1000);
});

test('knowledge map normalization returns null when no usable node remains', () => {
  assert.equal(normalizeKnowledgeMapArgs({ nodes: [{ name: '  ' }] }), null);
  assert.equal(normalizeKnowledgeMapArgs(null), null);
});
