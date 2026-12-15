import test from 'node:test';
import assert from 'node:assert/strict';
import {
  researchBriefFromTool,
  ResearchCreationError,
  START_DEEP_RESEARCH_TOOL,
} from '../src/services/core/researchCreation.ts';

test('deep research accepts a conversational brief and chooses a default deliverable', () => {
  assert.equal(
    researchBriefFromTool({ query: 'Compare CPU and GPU inference costs' }),
    'Compare CPU and GPU inference costs',
  );
  assert.match(
    researchBriefFromTool({ query: 'Compare two study methods', format: 'comparison' }),
    /comparison table/i,
  );
  assert.match(
    researchBriefFromTool({ query: '比较两种学习方法', format: 'comparison' }),
    /成果形式：方案对比/,
  );
});

test('deep research rejects form-like extra fields and empty goals', () => {
  assert.throws(() => researchBriefFromTool({ query: '   ' }), ResearchCreationError);
  assert.throws(
    () => researchBriefFromTool({ query: 'Study memory', scope: 'last year', sources: ['papers'] }),
    ResearchCreationError,
  );
  assert.deepEqual(START_DEEP_RESEARCH_TOOL.function.parameters.required, ['query']);
});

test('deep research caps the combined brief at the job contract limit', () => {
  const brief = researchBriefFromTool({ query: 'x'.repeat(1000), format: 'brief' });
  assert.ok(brief.length <= 1200);
});
