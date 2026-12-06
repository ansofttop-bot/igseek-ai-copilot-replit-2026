#!/usr/bin/env node
// IGseek stage 14 transformer: welcome page without chips, tuned hero
// composer, plus launcher in the active chat, welcomeCards preference
// drop. Runs from scripts/apply-queued-patches.sh AFTER the patch
// queue, same contract as scripts/apply-chat-hardening.mjs: exact
// block replacements with recorded occurrence counts, idempotent, and
// it fails the build loudly on source drift so a half-patched tree can
// never ship. Specs travel as gzipped base64 (single-line, immune to
// whitespace mangling in transit). Generated programmatically; do not
// edit the b64 blobs by hand.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const unspec = (b64) => gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');
const FILES = [
{
path: 'src/routes/app.tsx',
beforeSha: 'd730d0d4025fe58b318d240ce7523cb943b496cb2f5339b5515495bb87215197',
afterSha: 'd3cc6711879462c15b80901226f85bc8ba13d9198e645ed7c3270290b5e6aceb',
ops: [
{ id: 'app-launcher', count: 1, before: 'H4sIAHn2E2sC/32PwQqCQBiE7z7FtAepw+LJS6z2BhHRC/zaDy7tqri/SMi+ewVCEtLcZhjmY4BfmTsLWRdQOwrhTJ6LmfrHdWzFesYJ6u20dJ0LeqkqHDdSrSeuVETXc1vMu+9GLBNsaE1JU5gwek/DEzRY0o4qdsUse3X7MJCCRKhuPLcS1CFCrDj+UyjNxY3rU6rROSadK2SlyRZYGZMXwaDnphIBAAA=', after: 'H4sIAHn2E2sC/32OvQrCQBCE+zzFcIVosaRKd7lHEAtfYBMXcrhnJLshiPjuImjhD37lzDAzwCfxIM5ZDb2y2ZaLtIHPR/JxVKOX+aUQLdKFVOEH0eZSeLqAp8yk3Im2V1+H/aMAK7A790ORk1vY3ODZVf4EUtzp/PZvoAYLNQF1ivVzLFV3i25e19wAAAA=' },
{ id: 'app-welcome-cards-state', count: 1, before: 'H4sIAHn2E2sC/52QMW+DMBCF9/6KKxNICeoMJZEaZajULUOHKINrHgQF7Mg+ghDiv9fBtE2jTvXgs0933717RFIry7S3R929o5a6wUaY3C7Ignd3yQNl1FrsWDDCMKJsRcMDucOmp4EMuDWKukrluotrLUW9Y21EibgEvzKaMKhKC5wScT4l3Q05iOgxyyh4ClIaSQqWxx8gmxYu7SaNUepuJ2FbFJD8S4NfxPZKOpUhLlCc0PYaboq+ynKwqOrvQhKWNq1l3UwNzwOd0K8TsmwqVaZ0EXUL9//QuoZQNK6i2CPSGVsVFPrMOna9lF23udvwD0fDF0+ce+NpUBR56ujD7KfI80ncW2UZCubWy+XZoICBkrBLeRSqRB4sJjNm1mylN2wmGjT6gn9DxwXtD+71CZyu6SlEAgAA', after: 'H4sIAHn2E2sC/wMAAAAAAAAAAAA=' },
{ id: 'app-welcome-chips-state', count: 1, before: 'H4sIAHn2E2sC/7VYX28ctxF/96cg/NBKgE6VUqsPSuJAFhxVQI0GkgIXFfTA2+Xdsbf/QnKlXg0DllzXRR00r0WB1ug3UFwptWVL+gq736i/IXm3u3d7yCVA9KLb4XA4v9/MkEMyFqSJNuzwRERBGovtgcz0CtPCPK4JjtinLNdi33AjPrnD8LelFB998sT+ZkzCyCbjyehjL4h4V0SbTBslk/5YOJCJ+WxamKk0zsy0NMBC/VSNZuRplKqm8Ol9/Lu/dHi0/PEd/IKbD3s9EZilpWX26X3mXJQ9tpRwI4/Fb/gozc0yezKxSPDd2BdpGgGp1A8TP8rYZ+xw8pv+nniw2wOuzH4WyUSsjOHe3Up4NPqTYEaJJNR3VyxkyGXCsKpiiQwGGB1IzU6EGEJhDL+aCoWu7PcFvBKxUH0A9fYYzBgRDEB0yLZ2aW6YB3BcmlHDaMWeM2tkQM548u7ybNgJENYOIWGNr07Hu86errTDTkPxuziqID9W0ggWRIInWCAUFWiuYBb+mlwJ9jMmwj70uBa6DttN597AwSgT+4GSmWG5kRHhOpFmQPFOiQYMa4uejHXIGBvgE0HoN2FvO08WQmy9nod3D8kidvGzQvwgl1EIl1XKw5hnFeD1e52Qj1gvDZCEIcsintShbivBLVagyS0rIfNTvClmUqySJxRipmUoaPIfwCDrwQjTgeImGDSRfoFVEo9/EbTWq3loH4PM/YyrYSR0DbDiEkWSqpjBJ17L654SmtKxD32EGDYCkZlGgHdQVywWbIOlSiKZeTTOW2cMicsN02kENRAUMXEs1IhIgVo3ErFu4t31HiwE1rnbRHs0+b05p7QfpOnwt5mohbz4d/Ft+bfym/K0uC7esuK2fFbclKflWXFTkYHB98VN8V1xXb4qLhkGL4sP5SuGKeduytviQ3GJ/+flizpFc63DzgcIvOE3xTl9rrDiCr+uGBkqvoXmGQz+vTyjhS6Ld24y1jkjW5h9ZhWvYfDPGHnmfChfNWm1PjwvX8ICfCguf6rtovgXfLkt3pZ/Je+uAOuixuBLDFhWreOnDuL/LEigKj40WKtbGs8EY+/cXCIMky4JLiBd2xGIr2wcbkFXi30GJp+VL2CLgncFe8+JKmZ9tcrviJ7yhY2J5escim+muPynh/WTbD/Ff3zqnQPg18gWJAfCW7EIyQ1IOS/+a5PmhoD69COYFpudjmRqEDpjuGbGEevXYuAM3AP/KeUi2z3ouKR1pFG6U86v32PFhUvK7/GhTt5rtwZ0nvmk/0EJ+SP2t+K1deyifA53zm0Cwe9L61lV228g+Y48oay5BDO2Uspv2DiRr8u/QHZLSdig9bVNwwu/ObzFTlhZQyb5xd4RV+/JnGOSvLFc2nqnIr+hVPTLw8335ddw4Gbsjd8Cbm2wTu2CxPwbvxvZiF1A6+UM4f+YgP3xe+q4P5vqG5eqvmp5rKIEjr7E92537lQ9WOa6r/Ge/GRi38XugHYaHHRfZtXKkyYEfU80cm0SjiO0PFrikJjoTYLxubQKXsm3W0MxqnVY8ci3ab1U1buqibH27qoa9iR2+53DY66WOp2uwoodnfbM8hEauD+axsDy0WTyhNNp7I+4jOwuMIP8gVRmQKdlwFXIjiVnOzGU27DviEQo14F0G7OID03MSUMdCAiI0W202apBfzg9VMFGY9PZWFv7xfqaQ0vfv1pbYyEKb7M+vuFEE6V7a2vfz8XnMhIHmDHLxT5hUCJLlcXRTXVrDuwJHtq4e1XbW8UiBq4WKsiK5ULM52LPGpqTBN0oFw06rKDOR6VRJ8RKF2Jkm0dwmav2DNlHLod5RGGPhTC2VZwlZVYL+EGJSk8Y+rP1jU04jOrYSVM0e5Ml2/loG60I4XFXqAYjTlKnpKZT58SJFyNlIILh/lc5V6KdlwOuhyyS2HgAiz5ak2UrRK7QoNsOUiqaigY7bZOtr7I9cSzFib0BsY9WWS0V2ymaXrDGD936eNQsobGszlFDr87SeGAhnnZj3p/D0GTDwF2TN4DM7im9HLs6yJTB+BZAU1jaQ0IlAqdIQJc5fFLhWWUxZ0vdZVtN0ipmslxlUbOYvKjOS12rTouXL5Y9iONHLTlT3U+1UMcyEG2k+DttwkSvJwMpElO/2MaprTNKJ3QiPIpEBCcNp/mB0LpZoDN32jZeghFPGqxYwYSTSvTLRbDvRGlXzGJHYBJxopnO45ir0dzTlQIcwWt6VSF93kUPS8kgiQxc8NBRiSiSfYE0cRXVjvex6IJlekVoR91XQjRhO0kTt5MtBNzec1uAG8ODQYww0h3XHRRzzxWcGEoEFHJemzZzxFgOZa3/yFLQotuJeDS9ZL0kZDJsFgQJmhRY0UIM/J63NFePYMidCNpQrfdb0ddeN0TW6Y469N++gdhUd88aZIRP7v+2Dwu+yiU95rEg1zhxhJpDwv7s2jUaUnRS/ebO4EVNKrxwITK+RInrWTq2ARh0GIDieShbt8W9HG0zA7Jg6JRo56MwB5PJ7h0L4ZeKxZZh5ICWRqbJ3B1ga7azrXGA4pP9tMGBFzU58MKFOPg114M2ClDCCXVIWbP3rdqJ3L1gbuAC1R90ZJzxYKzfbKx/runAsObcg1n71mc15rSbqW5G3gqamK2oBbG/uLgLiB7kvV4kQrqErK6u0n3kaFXjCPdPyY+4GaxSy57GEHTY2uqGv9VMX3vGllZ1hDNiaW2F3Vu2qk9X2GH9HXrFPjbT0/X/AaatRb+JFwAA', after: 'H4sIAHn2E2sC/wMAAAAAAAAAAAA=' },
{ id: 'app-hero-container', count: 1, before: 'H4sIAHn2E2sC/1NQgACblMwyheScxOJiv8TcVFul3BJdC4W0nNQKhXLdtNKcHIXcxArdct2KHLCgbnJ+jpIdFwCtM/r6PQAAAA==', after: 'H4sIAHn2E2sC/1NQgACblMwyheScxOJiv8TcVFul3BJdQwOFtJzUCoVy3bTSnByF3MQK3XJdo4ocsKhucn6Okh0XAKkC/Aw/AAAA' },
{ id: 'app-hero-textarea', count: 1, before: 'H4sIAHn2E2sC/22OwQ6CMBBE737FhvsS0DZREn/BHzAcSlmksbRNW0LD1wuokYN72cy8mWQA9ie1COEmBrpmE3aj1jAogxMW2+/xzphLNQwiraI8b8pTUDOhsYageWD0wgQnPJkILiEDF/GUc3ANHiFSikuRrz1NolXmscic128yKyPxUhTQCv+sfla5WE4LSb3VLfkdYd/wf8wX3Fk5hsqOUSvzmbkFNHUxO7wAAJ2YTwEBAAA=', after: 'H4sIAHn2E2sC/22OQQ6CMBBF955iwn4IGGqUxCt4AcOilEEaS9u0JTScXooaWTiLmfz//k8GYD9Cce9vfKRrNmM/KQWj1Dhjsd0B7+xkYwMjj0mU5yopR14uhNpogvaBwXHtLXekA9iIFdiQVovHnEGgGNYiSz1FvJP6scqcNW+ySC3wUhTQcfesf1a5WlZxQYNRHbkdqb7h/5ituDdi8rWZgpL68+YWUNSH7PACtSIRgQEBAAA=' },
{ id: 'app-chips-rail', count: 1, before: 'H4sIAHn2E2sC/4VUTY/aMBC991dMabUCtYaELlpAsJe9Vr3uYYW0jmMSN44d2Q4JZfnvnThh+dw2kex4PON5783EAO2z639W1IkN/0m3unTw9gY21dUzl0zn/Ima2A7g7g76n7oAWMRiA0xSa3/RnC97tMhIewSxZZJw64RWFnJH7sHmc5wnkBgR+4EwLS0Jm43jcgwJLXCsyLqUEnJak4rUsvf4nhNxVh2iVBR2mNOi32f4+R1EXA9g+XgC0IOMSue0OrMBZHy73GEAfIMmeChpxOX+wsltC2TVxvcu9rR6koJly13f57RllAvXdx7KsDA6L9xgcHngba1a73fOQiHnwM8pzikJx2B0qWIeoxQQaRNz003kj1CMjINgNA0gpiabd/YqFY6PXoJhMF1BlHTrGR6nN9zM0eIjJ4eohLx8CSf4oru3vPuhPQqjcbCCoiY/YC157QdidAV4aG4J48ohJF+64QScocqKpvZNUbWxQFlDdG4ZlZwgqNlshT2gywJYaaw2pNDCH+F47Yjka3cu9+OFjgtbUHWi5u7Vw0rJA6r4cI7qd4ltuN4elgclZYLdbYTKUOKvO181D3b/ur/Mhvn8vmD6NGkvxbauyH0PrDM6488idulyFw6nexhdIR41kP/Ho3covhc4PJHjBqbL2EhqlqH4pWLU8Tb2JRwX9Qokp7FQCXEiSR2stXIk57Eo89bLt8I06HrhaMK+upEY/8Cuzf1Pc9XkH5HFOB+VYqnP75F/CeJIgC11m1twze0IfnLN5/4DPkdGDbYbhD6mdOV8y3Exau+QU+vp5bAY4UV63MSdv4MH6deUBQAA', after: 'H4sIAHn2E2sC/wMAAAAAAAAAAAA=' },
],
},
{
path: 'src/components/apk/ApkSettingsScreen.tsx',
beforeSha: '48158def222846b6b39349860648d77079ec48f757b4d1e74a011b6aa09c9ceb',
afterSha: 'b6d451733536f5f2b37916efa6c724dc925a9512d3139ae7996d04718f5da466',
ops: [
{ id: 'set-prefkey-type', count: 1, before: 'H4sIAHn2E2sC/yupLEhVCChKTUstSs1LTvVOrVSwVVBKzs8tSEwucUnNK84sqVRSqFFQKk/NAYqmOicWpRSDBTISC0oykyHspEygVElRZrJPfnK2kjUXAOJJwP5WAAAA', after: 'H4sIAHn2E2sC/yupLEhVCChKTUstSs1LTvVOrVSwVVBKzs8tSEwucUnNK84sqVRSqFFQykgsKMlMLgazkzLzc1NLijKTffKTs5WsuQD6+98vRQAAAA==' },
{ id: 'set-welcomecards-state', count: 1, before: 'H4sIAHn2E2sC/1NQSM7PKy5RiC5PzUnOz011TixKKdZRKE4tCUcSiFWwVSgtTg0uSSxJ1dDQVLC1UyhKTUwJKEpNSy1KzUtO1VBC1q+ko1BSVJqqqWnNBQA0qkWBYAAAAA==', after: 'H4sIAHn2E2sC/wMAAAAAAAAAAAA=' },
{ id: 'set-welcomecards-handler', count: 1, before: 'H4sIAHn2E2sC/1NQUFDITFPQyE6tVLC1tVVQKk/NSc7PTXVOLEopVtJUKE4tCUcS0ShLzClN1bTmAgAkzD1lOAAAAA==', after: 'H4sIAHn2E2sC/wMAAAAAAAAAAAA=' },
{ id: 'set-welcomecards-switch', count: 1, before: 'H4sIAHn2E2sC/22QwUrDQBCG732Kn5wqCN7F1EPxLvTged2MSWiaxN2NQUrA1oOH+ARefIVYGixF6yvMvlE35lAV5zQD//B9M8Chzi4V3ZCiVNKkjI2MYGKTkD+P9UWKc3hXlMhsRtBFGJI2cZZCChVoD6fw+IUb+2CXvLNPvOUN+It3vLYLNzT87vot+JMb2IUL9dHWqwb4Vbq4/gOdRFmJ2yKWU2gjlCGFXGWz3GjEKcg195CRML3Ea8fpeLbmlaMs7TP4zdYd1CFrbsEbXnPbCa6co3389tnxB5x386+UjEhOKfDnZf+AcXd0hSwdRyINnevwTiQFHcEfocgDYejwyaH3c8k7Rh+tcDIa7AFciWGsfQEAAA==', after: 'H4sIAHn2E2sC/wMAAAAAAAAAAAA=' },
],
},
{
path: 'docs/LIQUID_UI_INTEGRATION.md',
beforeSha: '2960ad97c56a256df9ce3e14d89c14062bd702b6d4ac5bcf871ebc738698f08b',
afterSha: 'be7ffa443f981ae507c199af7517791e25e7fec88577aaee38db7bec6dbe9157',
appendAnchor: 'H4sIAHn2E2sC/0vQ1U0syNbVSlAoyc9OzStWSMxLUSjJSFVISSzKBjFyU3ULMpOzU4sUCopSyzJTy/W4AJpXkKw0AAAA',
appendText: 'H4sIAHn2E2sC/3VVy47jNhC8+ysasxcbMD2PzCwCZ2Ngs8cNkiCTxR6CAKSllkWYIrl8jOxbPiJfmC9JkZI9WQQ5yRK7i13VXe3Fmzf0nNSB6f6Rlg93D2/F/YO4e1ptaWTTuIHJl9NRp97lRE2vfVyTs/huciR+4XAeew68WHyKHCiwdyFtSXlvzpR6vsB/Q60KR5wnbdMaz8G9cA2ISYWE1IpNyraUsuVFObI8iqZXuNcN3gF/Xc8HdZxSVZP0C08hyTkTKQV9OABMTfXtc0rOLoyeE66AlZW2MbFqyXX10PBBNWfqXGhYOM+WW5LvWk5Km7iTKDRov1ksBP2G6Is+pWwKCKGlVP4orKo1xYw6YtLORrlaV3w5p3woRAucSrxeEO1d6skHUERdlUUVoUjT564zTNx13CRSgWfhWuoQT7jQb1I8SehinD0ArHRqui32bvw836hCe7mxgusU6f0vH3Erd2iebXDX2TabymxQCaQq2s0MQK90qClgNxRxU9OTjl+VhBwZQ3NbG2bZpngLUW7f++MzJ7T+EJ+bwGxr1WjARFPVOStwy/LeZ3uMhS3QkHOmv//8i47MHvklYbgkfsmcQejF6RbxNPbOsOg0FPM59pe+7o3bryo14Fk3ihZNL4Vu/qdfdDufld4K3Tgr6cPzM4VsOBYV65AUKFpm23IA2D19/GFNvQoDYuKqqtwoS3umNjjvoQ+KVmRUmfX4JavYb+ZRgn/cdcQnRUXxQFuvKRQ6aNZS9KrhLSItRtIiVA7qJEZxMpLErjCa3h/Kh6Uy+lAwrhPRg7ZBHgBMHiymUg5JfFty66/7O8yRtj6nCqWt6MXvj4/+9MccMn15elu/VFjpk3gkvxcPmyd5ofNvV15ZFbFyhHylEj4hZqI9YCtkfyVaXYzrjcq2QcD21YHUGBXjT5iV729Kc2qouBz+54sQI+9vdvLiCfRCmVGdo8C8o2dQpq4I+S7mAVWcd3JDP09zhUw80YiUg60lA2XOLosBKlUh60bAS3Kvc2zUnk0Bdx68LjxmjK/3T9WjTrzc9ioudzSXspJ0YNguhfNs9OIpjbJPmyZioXwHrNkDxcblWcnEnjnVCYUiETanUcXJ1Y1BH4TqMH4iKU+HDB9XVxW9cyzeKgvs12yTHlhW06XLdNZSy9aQk19+VGf8H8iytvwaxtPwLhZD0FzQrmK8KJN5s/gHKOlU6mcGAAA=',
},
];
let failed = 0;
for (const f of FILES) {
let src;
try { src = readFileSync(f.path, 'utf8'); }
catch (e) { console.error('[apply-stage14] FAIL: cannot read ' + f.path + ': ' + e.message); failed++; continue; }
const cur = sha256(src);
if (cur === f.afterSha) { console.log('[apply-stage14] ' + f.path + ': already patched — ok'); continue; }
if (cur !== f.beforeSha) { console.error('[apply-stage14] FAIL: ' + f.path + ' sha256 matches neither the expected before- nor after-state — source drift, refusing to touch'); failed++; continue; }
let ok = true;
if (f.ops) {
for (const op of f.ops) {
const before = unspec(op.before);
const after = unspec(op.after);
const n = src.split(before).length - 1;
if (n !== op.count) { console.error('[apply-stage14] FAIL: ' + f.path + ' [' + op.id + '] expected ' + op.count + ' occurrence(s), found ' + n + ' — refusing to patch'); ok = false; break; }
src = src.split(before).join(after);
}
} else {
const anchor = unspec(f.appendAnchor);
if (!src.endsWith(anchor)) { console.error('[apply-stage14] FAIL: ' + f.path + ' append anchor missing — refusing to patch'); ok = false; }
else src = src + unspec(f.appendText);
}
if (!ok) { failed++; continue; }
if (sha256(src) !== f.afterSha) { console.error('[apply-stage14] FAIL: ' + f.path + ' post-image sha256 mismatch — refusing to write'); failed++; continue; }
writeFileSync(f.path, src);
console.log('[apply-stage14] ' + f.path + ': patched ok');
}
if (failed > 0) { console.error('[apply-stage14] ' + failed + ' file(s) failed — build refused'); process.exit(1); }
console.log('[apply-stage14] all files verified');
