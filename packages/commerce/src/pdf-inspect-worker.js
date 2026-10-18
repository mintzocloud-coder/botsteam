import {parentPort,workerData} from 'node:worker_threads';
import {PDFDocument,PDFDict,PDFName,PDFArray,PDFRef} from 'pdf-lib';
try {
 const document=await PDFDocument.load(workerData.bytes,{ignoreEncryption:false,throwOnInvalidObject:true});
 const pages=document.getPageCount();if(pages>workerData.maxPages||pages<1)throw new Error('PDF_PAGE_LIMIT');
 const forbidden=new Set(['JavaScript','JS','AA','OpenAction','Launch','EmbeddedFiles','EmbeddedFile','RichMedia','XFA','AcroForm','URI','GoToR','SubmitForm','ImportData']);
 const visited=new Set();let count=0;
 function walk(object) {
  if(!object||visited.has(object))return;visited.add(object);if(++count>100000)throw new Error('PDF_OBJECT_LIMIT');
  if(object instanceof PDFRef){walk(document.context.lookup(object));return;}
  if(object instanceof PDFName){if(forbidden.has(object.decodeText()))throw new Error('PDF_ACTIVE_CONTENT');return;}
  if(object instanceof PDFDict){for(const [key,value] of object.entries()){walk(key);walk(value);}return;}
  if(object instanceof PDFArray){for(const entry of object.asArray())walk(entry);return;}
  if(object.dict)walk(object.dict);
 }
 for(const [,object]of document.context.enumerateIndirectObjects())walk(object);
 parentPort.postMessage({ok:true,pages});
}catch{parentPort.postMessage({ok:false,reason:'PDF_INVALID_ENCRYPTED_ACTIVE_OR_LIMIT'});}
