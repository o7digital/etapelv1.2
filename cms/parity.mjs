import {parse} from 'parse5';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {languagePath,languageHash,locales,pathLocale} from '../src/lib/languageRoutes.mjs';
import {siteOrigin} from '../src/lib/seo.mjs';
import {sataFinderUrl} from '../src/lib/sataParts.mjs';

const attr=(node,name)=>node.attrs?.find(item=>item.name===name)?.value;
const find=(node,predicate)=>predicate(node)?node:(node.childNodes||[]).map(child=>find(child,predicate)).find(Boolean);
export function equivalentLink(value,route='/') {
  if(!value)return value;
  const url=new URL(value,new URL(route,siteOrigin));
  if(locales.some(locale=>value===sataFinderUrl(locale.code)))return sataFinderUrl('en');
  if(url.origin!==siteOrigin)return value;
  url.pathname=languagePath(url.pathname,'es');
  url.hash=languageHash(url.hash,'es');
  return url.pathname+url.search+url.hash;
}

// Compare facts and behavior, not translated prose or word counts. This catches
// missing sections, simplified specs, stale numbers, changed photos and PDFs.
export function pageFacts(html,route='/') {
  const document=parse(html),main=find(document,node=>node.tagName==='main');
  if(!main)throw new Error(`Missing main content: ${route}`);
  const facts={structure:[],media:[],links:[],forms:[],filters:[],numbers:[]};
  const visit=node=>{
    if(attr(node,'data-language-picker')!==undefined || attr(node,'data-seo-keywords')!==undefined || ['script','style','svg','noscript'].includes(node.tagName))return;
    if(node.tagName==='input' && attr(node,'name')==='idioma')return;
    if(node.tagName){
      facts.structure.push(node.tagName);
      if(['img','source','video'].includes(node.tagName))facts.media.push([node.tagName,...['src','srcset','poster','media'].map(key=>attr(node,key)||'')]);
      if(node.tagName==='a')facts.links.push(equivalentLink(attr(node,'href'),route));
      if(['form','input','select','textarea','option'].includes(node.tagName))facts.forms.push([node.tagName,...['name','type','method','required'].map(key=>attr(node,key)??null),node.tagName==='form'?equivalentLink(attr(node,'action'),route):node.tagName==='option'?attr(node,'value'):null]);
      for(const key of ['data-interest','data-subline','data-pattern','data-nozzle','data-lines','data-default-interest'])if(attr(node,key)!==undefined)facts.filters.push([key,attr(node,key)]);
    }
    if(node.nodeName==='#text')facts.numbers.push(...(node.value.match(/\d+(?:[.,]\d+)*/g)||[]));
    for(const child of node.childNodes||[])visit(child);
  };
  visit(find(document,node=>node.tagName==='body')||main);
  facts.numbers.sort();
  return facts;
}

export function parityDifferences(source,target) {
  return Object.keys(source).filter(key=>!isDeepStrictEqual(source[key],target[key]));
}

export async function verifyLanguageParity({directory='dist',origin,reportPath='.cms/language-parity.json'}={}) {
  const sitemap=await readFile(`${directory}/sitemap.xml`,'utf8');
  const paths=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>new URL(match[1]).pathname);
  const spanish=paths.filter(path=>pathLocale(path)==='es');
  const report={source:'es',pagesPerLanguage:spanish.length,languages:locales.map(locale=>locale.code),checked:0,failures:[]};
  const load=async path=>{
    if(!origin)return readFile(`${directory}${path==='/'?'':path}/index.html`,'utf8');
    const response=await fetch(origin+path,{signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw new Error(`${path}: HTTP ${response.status}`);
    return response.text();
  };
  const queue=[...spanish];
  async function worker(){
    for(;;){
      const sourcePath=queue.shift();if(sourcePath===undefined)return;
      const source=pageFacts(await load(sourcePath),sourcePath);
      for(const locale of locales.filter(locale=>locale.code!=='es')){
        const path=languagePath(sourcePath,locale.code);
        if(!paths.includes(path)){report.failures.push({path,reason:'Missing canonical translation'});continue;}
        try{
          const target=pageFacts(await load(path),path),differences=parityDifferences(source,target);
          if(differences.length)report.failures.push({path,differences});
          report.checked++;
        }catch(error){report.failures.push({path,reason:error.message});}
      }
    }
  }
  await Promise.all(Array.from({length:origin?6:2},worker));
  await mkdir('.cms',{recursive:true});
  await writeFile(reportPath,JSON.stringify(report,null,2));
  if(report.failures.length)throw new Error(`Language parity: ${report.failures.length} pages differ from Spanish. See ${reportPath}; first: ${JSON.stringify(report.failures.slice(0,3))}`);
  console.log(`Language parity: ${report.pagesPerLanguage} pages × 6 languages; ${report.checked} translations verified (sections, media, links, forms, filters and figures).`);
  return report;
}

if(process.argv[1]?.endsWith('/cms/parity.mjs'))await verifyLanguageParity({origin:process.argv[2]});
