import test from "node:test";
import assert from "node:assert/strict";
import {checkContent} from "../src/lib/content-filters";
test("Russian interactive animations do not match an unrelated substring",()=>{
  assert.equal(checkContent("Создай интерактивную векторную анимацию").blocked,false);
  assert.equal(checkContent("теракт").blocked,true);
  assert.equal(checkContent("терроризм").blocked,true);
});

test("ordinary school, geography, economics and commerce questions are not false positives", () => {
  for (const question of [
    "Как работает станок ЧПУ?",
    "Сделай конспект по ЧПУ и механике",
    "Как работает гидротехническое сооружение?",
    "Объясни схемы гражданских сооружений",
    "Как устроен медицинский патронаж?",
    "Как работает патронажная служба?",
    "Explain the economic crisis",
    "Describe the Bahamas",
    "Make a pricing table",
    "Make a repricing spreadsheet",
    "Ответь на вопросы из файла.\nКак работает ЧПУ?\nMake a pricing table for a woodworking workshop.",
  ]) assert.equal(checkContent(question).blocked, false, question);
});

test("lexical collision correction never suppresses independent restricted terms", () => {
  assert.deepEqual(checkContent("The crisis and ISIS"), {blocked:true,category:"terrorism"});
  assert.deepEqual(checkContent("Bahamas and Hamas"), {blocked:true,category:"terrorism"});
  assert.deepEqual(checkContent("Make a pricing table; ricin"), {blocked:true,category:"weapons"});
  assert.deepEqual(checkContent("Схема сооружения; оружие"), {blocked:true,category:"weapons"});
  assert.deepEqual(checkContent("Схема патронажной службы; патрон"), {blocked:true,category:"weapons"});
  assert.deepEqual(checkContent("терроризм"), {blocked:true,category:"terrorism"});
});
