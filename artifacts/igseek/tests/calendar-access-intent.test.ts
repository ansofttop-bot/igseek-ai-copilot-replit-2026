import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestsCalendarAccess} from '../src/lib/calendar-access-intent';

test('ordinary scheduling, industrial optimization, and generic calendars require no account',()=>{
  const ordinary=['Оптимизируй расписание работ одного станка с учетом штрафов и сроков.', 'Покажи оптимальное расписание для производственной линии', 'Составь расписание уроков', 'Расписание автобусов', 'Сделай календарь посадок', 'Расскажи, как пользоваться Google Calendar', 'Назови разницу между Google Calendar и расписанием смен', 'Оптимизируй расписание. Не используй Google Calendar.', 'Create a calendar template for winter', 'Optimize my production schedule', 'Explain how to add a Google Calendar meeting'];
  for(const prompt of ordinary) assert.equal(requestsCalendarAccess(prompt),false,prompt);
});
test('explicit personal calendar access and appointment requests can suggest connecting',()=>{
  for(const prompt of ['Открой мой календарь', 'Проверь моё расписание на завтра', 'Что в моём календаре?', 'Назначь встречу с Машей на 12:00', 'Добавь событие в мой календарь', 'Подключи Google Календарь', 'Schedule a meeting at 10', 'What’s on my calendar?', 'Check my schedule', 'Add my dentist appointment to Google Calendar']) assert.equal(requestsCalendarAccess(prompt),true,prompt);
});
