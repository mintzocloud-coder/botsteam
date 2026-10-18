import test from 'node:test';
import assert from 'node:assert/strict';
import { CanonicalCatalog } from '../src/index.js';

test('canonical product, variant, offers and marketplace listing remain distinct scoped identities',()=>{
 const catalog=new CanonicalCatalog(); catalog.createProduct({tenant:'a',id:'p'});
 catalog.createVariant({tenant:'a',id:'v',productId:'p',sku:'master',attributes:{size:'M'}});
 catalog.createOffer({tenant:'a',id:'o1',variantId:'v',supplier:'supplier1',fields:{cost:10}});
 catalog.createOffer({tenant:'a',id:'o2',variantId:'v',supplier:'supplier2',fields:{cost:12}});
 const target={org:'a',provider:'amazon',seller:'s',marketplace:'US',sku:'channelSKU'};
 const listing=catalog.linkListing({tenant:'a',id:'l',variantId:'v',target,providerReference:'remote'});
 assert.equal(listing.variantId,'v'); assert.equal(catalog.get({tenant:'a',id:'v',type:'variant'}).sku,'master');
 assert.throws(()=>catalog.linkListing({tenant:'a',id:'duplicate',variantId:'v',target,providerReference:'remote'}),/Existing target/);
 assert.throws(()=>catalog.createOffer({tenant:'b',id:'o',variantId:'v',supplier:'x'}),/Scoped/);
 assert.throws(()=>catalog.get({tenant:'b',id:'p',type:'product'}),/Scoped/);
});
test('catalog clones returned facts and rejects stale revisions and duplicate variants',()=>{
 const catalog=new CanonicalCatalog(); const product=catalog.createProduct({tenant:'a',id:'p',fields:{brand:'Mine'}});
 product.fields.brand='Tampered'; assert.equal(catalog.get({tenant:'a',id:'p',type:'product'}).fields.brand,'Mine');
 catalog.updateProduct({tenant:'a',id:'p',expectedRevision:1,fields:{brand:'New'}});
 assert.throws(()=>catalog.updateProduct({tenant:'a',id:'p',expectedRevision:1,fields:{}}),/Stale/);
 catalog.createVariant({tenant:'a',id:'v',productId:'p',sku:'sku1',attributes:{size:'M'}});
 assert.throws(()=>catalog.createVariant({tenant:'a',id:'v2',productId:'p',sku:'sku2',attributes:{size:'m'}}),/Duplicate canonical/);
});
