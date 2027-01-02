import { chromium } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport:{width:390,height:844}, colorScheme:'dark', isMobile:true, hasTouch:true });
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:5180/', {waitUntil:'domcontentloaded'});
await p.waitForTimeout(2200);
const cb = p.getByText('Essential cookies only'); if (await cb.count()) await cb.first().click().catch(()=>{});
await p.locator('button[aria-label*="navigation" i]').first().click().catch(()=>{});
await p.waitForTimeout(1000);
const out = await p.evaluate(() => {
  const findRules = (el, props) => {
    const hits = [];
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch { continue; }
      const walk = (list, media) => {
        for (const rule of list) {
          if (rule.cssRules) { walk(rule.cssRules, rule.conditionText || media); continue; }
          if (!rule.selectorText) continue;
          let matches = false;
          try { matches = el.matches(rule.selectorText); } catch {}
          if (!matches) continue;
          const hitProps = props.filter(pr => rule.style.getPropertyValue(pr));
          if (hitProps.length) hits.push({sel: rule.selectorText.slice(0,80), media, props: hitProps.map(pr=>`${pr}:${rule.style.getPropertyValue(pr)}`)});
        }
      };
      walk(rules, null);
    }
    return hits;
  };
  const o = {};
  const nc = [...document.querySelectorAll('a')].find(e=>(e.textContent||'').trim().startsWith('New chat')&&e.getBoundingClientRect().x<258);
  if (nc) o.newChat = {h: getComputedStyle(nc).height, minH: getComputedStyle(nc).minHeight, ml: getComputedStyle(nc).marginInline, rules: findRules(nc,['height','min-height','margin-inline-start','margin-inline','margin'])};
  const dir = document.querySelector('nav[class*=phoneDirectory]');
  if (dir) o.dir = {rect: dir.getBoundingClientRect().x, padL: getComputedStyle(dir).paddingLeft, ml: getComputedStyle(dir).marginLeft, parentPad: getComputedStyle(dir.parentElement).paddingLeft, parentCls: String(dir.parentElement.className).slice(0,40)};
  const rl = [...document.querySelectorAll('a')].find(e=>/品质因数/.test(e.textContent||''));
  if (rl) o.recentLink = {h: getComputedStyle(rl).height, minH: getComputedStyle(rl).minHeight, rules: findRules(rl,['height','min-height','padding']).slice(0,6)};
  const sa = [...document.querySelectorAll('button')].find(e=>/list options/i.test(e.getAttribute('aria-label')||'')&&e.getBoundingClientRect().x<258);
  if (sa) o.sectAction = {w: getComputedStyle(sa).width, minW: getComputedStyle(sa).minWidth, cls: String(sa.className).slice(0,60), rules: findRules(sa,['width','min-width','height','min-height']).slice(0,6)};
  const upg = [...document.querySelectorAll('a')].find(e=>(e.textContent||'').trim()==='Upgrade'&&e.getBoundingClientRect().y>700);
  if (upg) o.upgrade = {h: getComputedStyle(upg).height, cls: String(upg.className), display: getComputedStyle(upg).display, rules: findRules(upg,['height','display','padding-inline','background'])};
  return o;
});
console.log(JSON.stringify(out,null,1).slice(0,5000));
await b.close();
