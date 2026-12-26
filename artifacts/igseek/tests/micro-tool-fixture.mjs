export const fixture={
  kind:"calculator",title:"Расчёт плитки",description:"Площадь с учётом запаса и стоимость",
  fields:[
    {id:"length",label:"Длина",unit:"м",initial:4,min:0,max:null},
    {id:"width",label:"Ширина",unit:"м",initial:3,min:0,max:null},
    {id:"waste",label:"Запас",unit:"%",initial:10,min:0,max:100},
    {id:"price",label:"Цена за метр",unit:"₽",initial:490,min:0,max:null},
  ],
  outputs:[
    {label:"Площадь покупки",unit:"м²",digits:2,expr:{op:"mul",args:[{op:"mul",args:[{op:"ref",id:"length"},{op:"ref",id:"width"}]},{op:"add",args:[{op:"number",value:1},{op:"percent",args:[{op:"ref",id:"waste"}]}]}]}},
    {label:"Стоимость",unit:"₽",digits:2,expr:{op:"mul",args:[{op:"mul",args:[{op:"mul",args:[{op:"ref",id:"length"},{op:"ref",id:"width"}]},{op:"add",args:[{op:"number",value:1},{op:"percent",args:[{op:"ref",id:"waste"}]}]}]},{op:"ref",id:"price"}]}},
  ],
  followUp:{kind:"form",title:"Заявка на плитку",description:"Сохранить контакт и расчёт",submitLabel:"Добавить заявку",fields:[
    {id:"name",label:"Имя",kind:"text",required:true},
    {id:"email",label:"Email",kind:"email",required:false},
    {id:"consent",label:"Согласие на сохранение",kind:"checkbox",required:true},
  ]}
};
