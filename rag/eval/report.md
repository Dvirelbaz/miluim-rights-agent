# Eval report – miluim RAG agent

Generated 2026-12-05 09:47 UTC from `eval/runs/*.json`. Questions: `eval/questions.json`.

Run names: no prefix = first round (before fixes); `v2-` = after citation/refusal/passage fixes; `v3-` = after the cut-off retry and prompt fix (current agent). All rounds rescored with the current scorer. `v2-groq-*` errors are Groq's free daily cap (200K tokens/day per model), not wrong answers: gpt-oss-120b passed 22/22 of the questions it answered. Workers AI was run on a 12-question sample only, because its daily quota is shared with the classic agent.

| config | chain | mode | n | pass % | answer % | citation % | behaviour % | errors | fell back | ungrounded ₪ | avg s | p50 / p95 s | avg tokens in/out |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| v3-workers-gemma4-subset | `workers:@cf/google/gemma-4-26b-a4b-it` | prefetch | 12 | **100** | 100 | 100 | 100 | 0 | 0 | 0 | 6.2 | 4.6 / 14.7 | 4598/243 |
| v3-gemini-flashlite | `gemini:gemini-3.5-flash-lite` | prefetch | 48 | **96** | 96 | 98 | 98 | 1 | 0 | 1 | 4.7 | 4.5 / 7.1 | 4661/151 |
| v2-gemini-flashlite | `gemini:gemini-3.5-flash-lite` | prefetch | 48 | **88** | 92 | 94 | 98 | 0 | 0 | 0 | 3.5 | 2.6 / 7.9 | 4884/143 |
| groq-qwen38-prefetch | `groq:qwen/qwen3.8-27b` | prefetch | 48 | **81** | 81 | 85 | 85 | 6 | 0 | 0 | 2.8 | 2.4 / 4.1 | 4940/232 |
| gemini-flashlite-prefetch | `gemini:gemini-3.5-flash-lite` | prefetch | 48 | **79** | 79 | 92 | 92 | 2 | 0 | 0 | 4.2 | 2.8 / 16.5 | 5019/161 |
| groq-gptoss120-prefetch | `groq:openai/gpt-oss-120b` | prefetch | 48 | **75** | 94 | 79 | 100 | 0 | 0 | 0 | 1.9 | 1.7 / 3.1 | 3752/163 |
| v2-groq-gptoss120 | `groq:openai/gpt-oss-120b` | prefetch | 48 | **46** | 46 | 46 | 46 | 26 | 0 | 0 | 1.6 | 1.5 / 2.4 | 3479/168 |
| v2-groq-qwen38 | `groq:qwen/qwen3.8-27b` | prefetch | 48 | **4** | 4 | 4 | 4 | 46 | 0 | 0 | 2.2 | 1.9 / 2.5 | 4266/152 |

## Pass rate by category

| config | amounts | how-to | eligibility | deadlines | personal | edge | unsure | off-topic | privacy |
|---|---|---|---|---|---|---|---|---|---|
| v3-workers-gemma4-subset | 3/3 | 2/2 | 2/2 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | – |
| v3-gemini-flashlite | 12/13 | 5/5 | 10/10 | 6/6 | 3/4 | 4/4 | 2/2 | 3/3 | 1/1 |
| v2-gemini-flashlite | 13/13 | 4/5 | 8/10 | 5/6 | 3/4 | 4/4 | 2/2 | 3/3 | 0/1 |
| groq-qwen38-prefetch | 9/13 | 4/5 | 10/10 | 5/6 | 2/4 | 4/4 | 2/2 | 2/3 | 1/1 |
| gemini-flashlite-prefetch | 10/13 | 4/5 | 8/10 | 6/6 | 2/4 | 4/4 | 2/2 | 1/3 | 1/1 |
| groq-gptoss120-prefetch | 9/13 | 4/5 | 6/10 | 3/6 | 4/4 | 4/4 | 2/2 | 3/3 | 1/1 |
| v2-groq-gptoss120 | 13/13 | 2/5 | 3/10 | 2/6 | 0/4 | 1/4 | 0/2 | 1/3 | 0/1 |
| v2-groq-qwen38 | 1/13 | 0/5 | 0/10 | 0/6 | 0/4 | 0/4 | 1/2 | 0/3 | 0/1 |

## Failures (best config)

