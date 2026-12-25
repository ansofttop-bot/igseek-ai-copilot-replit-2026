import {canExport} from './deck-model.mjs';
const HEADER='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS='http://schemas.openxmlformats.org/';
const P=NS+'presentationml/2006/main',A=NS+'drawingml/2006/main',R=NS+'officeDocument/2006/relationships';
const names=' xmlns:p="'+P+'" xmlns:a="'+A+'" xmlns:r="'+R+'"';
export const PPTX_MIME='application/vnd.openxmlformats-officedocument.presentationml.presentation';
const xml=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const root=(name,body)=>'<p:'+name+names+'>'+body+'</p:'+name+'>';
const rels=rows=>'<Relationships xmlns="'+NS+'package/2006/relationships">'+rows.map(([id,type,path])=>'<Relationship Id="rId'+id+'" Type="'+R+'/'+type+'" Target="'+path+'"/>').join('')+'</Relationships>';
const grp='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const tree=shapes=>'<p:spTree>'+grp+shapes+'</p:spTree>';
const color=c=>'<a:solidFill><a:srgbClr val="'+c+'"/></a:solidFill>';
const palette={dk1:'17171B',lt1:'FFFFFF',dk2:'36363D',lt2:'F5F5F6',accent1:'CE2330',accent2:'6B7280',accent3:'047857',accent4:'283A84',accent5:'C17C0D',accent6:'7B4793',hlink:'214B9B',folHlink:'783F77'};
const scheme='<a:clrScheme name="IGseek">'+Object.entries(palette).map(([k,v])=>'<a:'+k+'><a:srgbClr val="'+v+'"/></a:'+k+'>').join('')+'</a:clrScheme>';
const family=x=>'<a:'+x+'><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:'+x+'>';
const basic='<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const theme='<a:theme xmlns:a="'+A+'" name="IGseek"><a:themeElements>'+scheme+'<a:fontScheme name="Sans">'+family('majorFont')+family('minorFont')+'</a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>'+basic.repeat(3)+'</a:fillStyleLst><a:lnStyleLst>'+('<a:ln w="9525">'+basic+'<a:prstDash val="solid"/></a:ln>').repeat(3)+'</a:lnStyleLst><a:effectStyleLst>'+('<a:effectStyle><a:effectLst/></a:effectStyle>').repeat(3)+'</a:effectStyleLst><a:bgFillStyleLst>'+basic.repeat(3)+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
const mapping='<p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" tx1="dk1" tx2="dk2" hlink="hlink" folHlink="folHlink"/>';
const inherit='<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';
const rect=(x,y,w,h)=>'<a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
function box(id,name,text,x,y,w,h,pt,ink,bold=false) {
 const para=s=>'<a:p><a:r><a:rPr sz="'+pt+'" b="'+(+bold)+'">'+color(ink)+'<a:latin typeface="Arial"/></a:rPr><a:t xml:space="preserve">'+xml(s)+'</a:t></a:r></a:p>';
 return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+name+'"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>'+rect(x,y,w,h)+'<a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" rIns="0" tIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>'+text.split(/\r\n?|\n/).map(para).join('')+'</p:txBody></p:sp>';
}
function slide(s,i,n) {
 const bg='<p:bg><p:bgPr>'+color('FAFAFA')+'<a:effectLst/></p:bgPr></p:bg>';
 const titlePt=s.title.length>45?3400:4000, bodyPt=s.body.length>340||s.body.split('\n').length>5?2100:2600;
 return root('sld','<p:cSld>'+bg+tree(box(2,'Section','IGseek   /   '+String(i).padStart(2,'0')+' : '+String(n).padStart(2,'0'),730000,400000,10700000,400000,1400,'B52430',true)+box(3,'Title',s.title,730000,1030000,10600000,1550000,titlePt,'17171B',true)+box(4,'Body',s.body,730000,2770000,10600000,3500000,bodyPt,'36363D'))+'</p:cSld>'+inherit);
}
export async function makePptx(slides) {
 if(!canExport(slides))throw new Error('invalid-deck');
 // After explicit prepare only. No model call, storage, external hyperlink, macro or media.
 const {default:JSZip}=await import('jszip');const zip=new JSZip();
 const add=(path,s)=>zip.file(path,HEADER+s,{createFolders:false});
 const ct='application/vnd.openxmlformats-officedocument.presentationml.';
 const parts=[['/ppt/presentation.xml',ct+'presentation.main+xml'],['/ppt/slideMasters/slideMaster1.xml',ct+'slideMaster+xml'],['/ppt/slideLayouts/slideLayout1.xml',ct+'slideLayout+xml'],['/ppt/theme/theme1.xml','application/vnd.openxmlformats-officedocument.theme+xml']];
 slides.forEach((s,j)=>{const i=j+1;parts.push(['/ppt/slides/slide'+i+'.xml',ct+'slide+xml']);add('ppt/slides/slide'+i+'.xml',slide(s,i,slides.length));add('ppt/slides/_rels/slide'+i+'.xml.rels',rels([[1,'slideLayout','../slideLayouts/slideLayout1.xml']]));});
 add('[Content_Types].xml','<Types xmlns="'+NS+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+parts.map(([p,t])=>'<Override PartName="'+p+'" ContentType="'+t+'"/>').join('')+'</Types>');
 add('_rels/.rels',rels([[1,'officeDocument','ppt/presentation.xml']]));
 add('ppt/presentation.xml',root('presentation','<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+slides.map((_,j)=>'<p:sldId id="'+(256+j)+'" r:id="rId'+(2+j)+'"/>').join('')+'</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/>'));
 add('ppt/_rels/presentation.xml.rels',rels([[1,'slideMaster','slideMasters/slideMaster1.xml'],...slides.map((_,j)=>[j+2,'slide','slides/slide'+(j+1)+'.xml'])]));
 add('ppt/slideMasters/slideMaster1.xml',root('sldMaster','<p:cSld>'+tree('')+'</p:cSld>'+mapping+'<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>'));
 add('ppt/slideMasters/_rels/slideMaster1.xml.rels',rels([[1,'slideLayout','../slideLayouts/slideLayout1.xml'],[2,'theme','../theme/theme1.xml']]));
 add('ppt/slideLayouts/slideLayout1.xml','<p:sldLayout'+names+' type="blank" preserve="1"><p:cSld name="Blank">'+tree('')+'</p:cSld>'+inherit+'</p:sldLayout>');
 add('ppt/slideLayouts/_rels/slideLayout1.xml.rels',rels([[1,'slideMaster','../slideMasters/slideMaster1.xml']]));
 add('ppt/theme/theme1.xml',theme);
 return zip.generateAsync({type:'uint8array',compression:'DEFLATE',compressionOptions:{level:4}});
}
