import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { requestedSkillId, requestedChatSkillId } from '../src/lib/skill-request.ts';
const registry = JSON.parse(fs.readFileSync(new URL('../skills/registry.json', import.meta.url), 'utf8'));
const skill = fs.readFileSync(new URL('../skills/data-analysis/SKILL.md', import.meta.url), 'utf8');
test('data analysis is a real registered skill and distinguishes guidance from actual calculation',()=>{
  assert.equal(registry.skills.filter(s=>s.id==='data-analysis').length,1);
  assert.match(skill,/not causation/);
  assert.match(skill,/Do not invent a statistic/);
});
test('affirmative native and English language requests select data analysis, without changing composer marker behavior',()=>{
  for(const prompt of ['Проведи исследование; примени навык анализа данных для статистической обработки и проверки корреляций','Используй навык «Анализ данных».','Apply the data-analysis skill.','Use data analysis skill']) {
    assert.equal(requestedSkillId(prompt),null);assert.equal(requestedChatSkillId(prompt),'data-analysis');
  }
  assert.equal(requestedChatSkillId('[IGseek skill: frontend-design]\nПримени навык анализа данных'),'frontend-design');
});
test('mere mentions, negative commands and invalid markers do not become explicit data skill requests',()=>{
  for(const prompt of ['Что такое навык анализа данных?','Не применяй навык анализа данных.','Do not use the data-analysis skill.','[IGseek skill: ../data-analysis]','Покажи список навыков анализа данных']) assert.equal(requestedChatSkillId(prompt),null);
});
