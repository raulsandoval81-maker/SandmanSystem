"""One Coach Operations Hosting release. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/coach-journey-support-production.yml'
APPROVAL = 'APPROVE_COACH_JOURNEY_SUPPORT_61_FILES'
BASE = 'd951d3116cfef9aae3d5bee322bf900e78363c98'
# Run 53232757913, artifact 18437634444.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3258,
 'inventoryDigest': 'f41661b875d0bb304b9061314e7538b8411b3c8193b15b6715c7e2d1d5d5827f',
 'release': 'sites/sandman-main/channels/live/releases/1798855300667000',
 'version': 'sites/sandman-main/versions/c25da5cf58ead4fb'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
OLD = {'/assets/js/athlete-collection-belt-art.js': '7282ed7bbb15541157191d995abc6696df5c840cb7112b20a48739328eb69745',
 '/assets/js/simplified-skill-tree-presentation.js': '43c194ed73f4584bf2adbf4f1d0fb8cd86a678c476ba764dbd8de4ea815b1697',
 '/athletes/arsenal/combat/p2l/path2legend-simplified-skill-tree.js': '5299e7e6f8145c6a514b5f8ba847124525e752e6667c54241ef139d06f7fa41b',
 '/athletes/arsenal/combat/q2m/mma/study/mma-tree.js': 'f21e531c74012cbdbf6ceb61999d977b71665373992727f4dbb5bbdf41c970ae',
 '/coaches/_ui/coach-shell.css': 'f35be6de0cf7b19bdaafed0617e5be02bcdcab327f65b9795b1c76cfc81bfe44',
 '/coaches/cards/adult/q2m-mma/index.html': 'd0106748a0967a27fe5dacd2b7bbd075ebd6d935e889961720f9785bcba36857',
 '/coaches/cards/coach-discipline-workspace.css': '4962b8108b689eaa4435fdd0c2b92966a384ef8b0a89ec978c876963683070d1',
 '/coaches/cards/games/teen/cowboys-and-bulls.html': 'db2e1cd21ce2b843c81e1f15f199036f391a0fa4f8a8b026763e5a61fd53f57b',
 '/coaches/cards/games/teen/king-of-the-mat.html': '3a927fbc048fc534aa7eebed6ddec5c4d4b278ff99f0b814d1656bd593f763ea',
 '/coaches/cards/games/teen/last-man-standing.html': '2040259d0fd2d9653b6c830ca684417b21c81980f6f152c89ce2361df52724bc',
 '/coaches/cards/games/teen/power-ball.html': 'efd00b0f5b9e7739b8f40dcf801e4f278e4fb95391abffbff0a852a95f5f759f',
 '/coaches/cards/games/teen/push-out-war.html': 'fa5fd1010fbba374485904c080ceb3742d63ab64137bffb8ccf66b6d13c9fc11',
 '/coaches/cards/games/teen/slap-back.html': '2292a17e594cb860183ed606afc2c026c8db8577fc0eb00f6be9fbd6c33350c9',
 '/coaches/cards/games/teen/snake-pit.html': '4583fe3d58a26e6d12abb87ae035d60b7a16c00d8441348ca2a8aae6a6f633b9',
 '/coaches/cards/games/youth/bone-fight.html': '43616cbcf1416a4db8172b6e922492da13fa8c6e7f5a93576edb31b0ad176b38',
 '/coaches/cards/games/youth/fox-tail.html': '4dfd6e119deaa306e3f18592e580ba7d2ffa51418195756d00fba0f94c9b3783',
 '/coaches/cards/games/youth/knot-pull.html': 'a52ab12fddbbacbf343c70a308c3a0fff9cffb088b08d21ecfa6f644485df92c',
 '/coaches/cards/games/youth/land-sea-air.html': 'dcdd2ea26c473f51a493eaba53e41797ecffbe6c6023d7887f1a1b6185fe4eed',
 '/coaches/cards/games/youth/queen-bee.html': '1d554ac68f08a8efd789230bf511d003754fda6534093e34218f237699b4bf94',
 '/coaches/cards/games/youth/sharks-and-minnows.html': 'cb53329047e0c2b96e8b1ce0d99e5af5b3f72c206678b22806efd39da4e743dc',
 '/coaches/cards/games/youth/steal-the-bacon.html': 'dcce9eaee88d2d02a3cad5653d3b8ab766e85f67cdc186b5442edef80b2ae786',
 '/coaches/cards/shared/support-presentation.css': None,
 '/coaches/cards/support/grappling/conditioning/endurance/index.html': '31a4d987a85ff51b18b7a2fbcb2840286e7d1358402ccec1f4481ee881214f13',
 '/coaches/cards/support/grappling/conditioning/index.html': 'f1912f02d025ae1dc9658eab13db6218b8bb24fb497a548596434256f968d0c4',
 '/coaches/cards/support/grappling/conditioning/partner/index.html': '7aef1d7ab0aa8b5edd39fd72cf5b32d4c953d116f4f667700ab7c8f2c8228f5f',
 '/coaches/cards/support/grappling/conditioning/strength/index.html': 'ae0867bc299775dc5a07a860a6fa3b0d4ff78aec931cbb2023504d5799738c9f',
 '/coaches/cards/support/grappling/warmups/index.html': '36e20bacf6f7d6098376b56ee834057328497074494f55318ad680f2e5c61d38',
 '/coaches/cards/support/mma/conditioning/endurance/index.html': '46514550d1eaf0ddf625646b744fc0e26d7ac63a2b410d2929c81226d404dda9',
 '/coaches/cards/support/mma/conditioning/index.html': '154ba7e6eecdbcd33e57f0f2abe6024986e805edb407da144e244e9e6d665c56',
 '/coaches/cards/support/mma/conditioning/partner/index.html': 'b08bccacd418b9257dd119427bb93ee606425b24d69895f39b2cc8f120fff41e',
 '/coaches/cards/support/mma/conditioning/strength/index.html': '9a2013e21a4e7b5d1775d02396a4ef0e8bb08a24eea1511fd9a03939666d2c61',
 '/coaches/cards/support/mma/mma-games/clinch-break-game.html': 'c0537d276a9ff54fab77033e3855ecb8480708916b66b54a6049e384dfddf968',
 '/coaches/cards/support/mma/mma-games/ground-to-stand.html': '5fc14fb4923ffa0b0885d227cafd4f32921f0e0d610f4c871372ac0cd2a70e42',
 '/coaches/cards/support/mma/mma-games/index.html': '6d94e89bd0cff55bf07f5ea8362abbf7177c911464ed2f411b9ea78f0343320a',
 '/coaches/cards/support/mma/mma-games/range-change-tag.html': 'aef8e0a64f90fd864b3ec95c774eda7753540dec12e3f12fd1c14b860b18cab2',
 '/coaches/cards/support/mma/mma-games/sprawl-and-return.html': '8a6c3c6a2e9cf0a1f50ebfac823862f810d9311d4c1545723b6b1896d77625e4',
 '/coaches/cards/support/mma/mma-games/strike-to-shot.html': 'e214569f1671ea7a466f07f067486938daa80b2b1015851adf14c2e9a5b492f9',
 '/coaches/cards/support/mma/mma-games/wall-walk-race.html': '8c7fe0400b54fd7df190130b661830ffe5abee947f47dab42f7d93464525e6e9',
 '/coaches/cards/support/mma/warmups/index.html': 'b63c0910018f58b0c94252a9b32105581727dea503a83a68043efd93ebfa91dc',
 '/coaches/cards/support/striking/conditioning/endurance/index.html': '2e2ced306637b68be95e564657d72e8519b93e28cd7d0a9a37975cf711eff07c',
 '/coaches/cards/support/striking/conditioning/index.html': 'fc971f58a56dddc6ad2733cb519f07d1e54937d767cf7875c56d44cef5ed83cc',
 '/coaches/cards/support/striking/conditioning/partner/index.html': '177364d854ff2e52075702a1808f89dbe1e9ab5af6d3e98f850bd8ed83b26b9b',
 '/coaches/cards/support/striking/conditioning/strength/index.html': 'c909431569d50f0c3aeafe7940e161897c87d642096eefd5c4dd75d424a8712e',
 '/coaches/cards/support/striking/striking-games/angle-race.html': '0172ac5a76a0c1e0a3884717558427cbda64ee2955c6d5a4bf6dc2a334dea5d8',
 '/coaches/cards/support/striking/striking-games/index.html': '5d891d5cc5132a5aa228b6ff7c142458cbb2fadbf25d6c17c3ff2bfb87815e6f',
 '/coaches/cards/support/striking/striking-games/jab-tag.html': '99d0daabb58e58f8fd85c415711cf640f58c22bb4f252545907f58b5c7a2c31c',
 '/coaches/cards/support/striking/striking-games/mirror-footwork.html': 'bef3aac6070e564b1d180ca2a70dfc14cade25b7fc7baf410c94957d52922fd2',
 '/coaches/cards/support/striking/striking-games/range-finder.html': 'efc2e43b5fd9636057d3ee60526a2229bd066072ea658eaa47a77b90d9d17a1f',
 '/coaches/cards/support/striking/striking-games/reaction-callout.html': '44af0aece90f030ce4d43ab7fdc4adc260b9256893af9eaf14fc4277af2742be',
 '/coaches/cards/support/striking/striking-games/touch-and-move.html': '47773b6ae51fd77df944af343856de529c94d694e34891f4d4d9415714535b13',
 '/coaches/cards/support/striking/warmups/index.html': '4c6dac365cd312aa8974158389381f5507d052c1840957b12c847284f9bcb3dc',
 '/coaches/cards/teen/p2l-boxing/index.html': 'd4acfe17ca2c8c2359d943a174d58e2aae7f81b30a1993f1f5ec5cbb1c599b96',
 '/coaches/cards/teen/p2l-boxing/t3/index.html': 'd1fed438f5755456c5c936da155a4d3dd818ebd15f44cd3df7525cd4b3dec878',
 '/coaches/cards/teen/p2l-boxing/t4/index.html': '25931881d903f21063e6df721d3a70fde3e9bcb848853980fad305e6d311bccb',
 '/coaches/cards/teen/p2l-kickboxing/index.html': '9517a4fa229804175eca54456c5990d00953aeb1fdd0b5f25e5af1772a5bedf8',
 '/coaches/cards/teen/p2l-wrestling/index.html': 'f6ee5e9dbd11351a25ed3726401d8d39a0c42cd8569b96349ac2a2c6146e3c21',
 '/coaches/cards/teen/p2l-wrestling/t0/index.html': '3e4bcadbb4d5e5c6faa847d2512398115080d15e1dfcb49d5675b34d72e13af8',
 '/coaches/cards/teen/p2l-wrestling/t1/index.html': '59faaf59938eaa9d63879e0811355d9cdb0183b5a25092d20a39b9bc76303bcb',
 '/coaches/cards/teen/p2l-wrestling/t2/index.html': '74465a2f2859831f7a7fab4e1cbd01ee27f2d6f4be178e9274fc6c395e395f5d',
 '/coaches/cards/teen/p2l-wrestling/t3/index.html': '8199c97144f9ddd0245276e5937fe2ef2db0d418d25d7e9efad7e5ef05ffc789',
 '/coaches/cards/teen/p2l-wrestling/t4/index.html': 'e9b8f2702650a7668525eb012cfbdec68891917798806c3721c279f1dff58d53'}
NEW = {'/assets/js/athlete-collection-belt-art.js': '3e9156c5d264536766fda92ac109a0b3359d02e83344b002c4770b948f6b7f79',
 '/assets/js/simplified-skill-tree-presentation.js': '461ad0ca2d7606ac9cc2e321bfc62047d2a32df4fe790b0f4484d553447be44e',
 '/athletes/arsenal/combat/p2l/path2legend-simplified-skill-tree.js': 'bce1a2971777ce40555e66ebb73a850f8250330701e73d566fc3223a5d4c8a29',
 '/athletes/arsenal/combat/q2m/mma/study/mma-tree.js': 'd2adad912a17176dbb0998f333a3014a76d3cdf5f81b82f10f8881704e3534bb',
 '/coaches/_ui/coach-shell.css': 'a230a50d52daa149b16eb9dad8c852cb320570e560106790d0963652e6c43389',
 '/coaches/cards/adult/q2m-mma/index.html': 'cbac088d712b60528b33aa7d607e9915212634c668e71521173ffd7701196a09',
 '/coaches/cards/coach-discipline-workspace.css': '307e4e82b8f09639e5a5ea66ed6ac336e85603c535a24d53960feddda5f8035f',
 '/coaches/cards/games/teen/cowboys-and-bulls.html': '85f156346cba052a9ea098790c10d340edb7d53c35dc162a7febff4d43e94975',
 '/coaches/cards/games/teen/king-of-the-mat.html': 'a9118f6df7d4590cae26c459d7c60d8e5f269aafc4daa141e714e77f93e2909b',
 '/coaches/cards/games/teen/last-man-standing.html': 'c3581498938c07087efe8f674419fb89827e1b6fc315c4037393a8f0a47eedd6',
 '/coaches/cards/games/teen/power-ball.html': 'a7161245ce12070589d75d91ea5870064929e113d1b5d7669a6a3abbae3c31c2',
 '/coaches/cards/games/teen/push-out-war.html': 'a02d9d0c3304baa93a99952249139c0fb013153dc21646044022bffb9c7981b9',
 '/coaches/cards/games/teen/slap-back.html': 'cbd914aaf8af1f4bab90985f59e97bff0c33fd1d96e94c90e2d00fc8a42f4f4f',
 '/coaches/cards/games/teen/snake-pit.html': '123e84f0e4745340f4bfc150cab955f37c42335f5773540bf424433bcaf2fe7d',
 '/coaches/cards/games/youth/bone-fight.html': '70efca38dbe5fa0d093e219e174a39e40a9c8bbf7355c7d6a3c8e44ac7bcc999',
 '/coaches/cards/games/youth/fox-tail.html': '541fe9dc8667f2b007e2a4c95449374c05faf388dbf4d337662d6862ee33a513',
 '/coaches/cards/games/youth/knot-pull.html': 'ed5b7b1c29bcad687ef15dd4a283980fa5f4d90110264724be2cccc767d9c624',
 '/coaches/cards/games/youth/land-sea-air.html': 'bbefb69e05b342d2af5d03bd25796e737e59d2ac97eca3c2c42f964a15539dab',
 '/coaches/cards/games/youth/queen-bee.html': '924be825c80ca1d35247c1565cbf3f4fbc4c09d2ab74d851bdbeb9678c34789c',
 '/coaches/cards/games/youth/sharks-and-minnows.html': '50e8d236a14dc613d41f899f1ac8fd7e265b9ac220d7c4e128194396928f7fbf',
 '/coaches/cards/games/youth/steal-the-bacon.html': '6d778f79b232e761ab5dd81abf18014ebe4f3e3759c8cfff313e00e84c02e7a6',
 '/coaches/cards/shared/support-presentation.css': '3c42d5191dcf90a0d37bea09c53d4f0563c1abf544692b488b3c5f73c14ef438',
 '/coaches/cards/support/grappling/conditioning/endurance/index.html': 'f4b08be66efc9ae38a050b0610a6261390967fe45fd49698c2c03f2b59a84376',
 '/coaches/cards/support/grappling/conditioning/index.html': 'fc75c1cb13e125e13075fad7cbce7aef8064315c5397010afcd501cbf0304838',
 '/coaches/cards/support/grappling/conditioning/partner/index.html': 'fb54931db104a2ead34087d933f26b73c8218801ed9f5f1747e6c67948ad225e',
 '/coaches/cards/support/grappling/conditioning/strength/index.html': '4ad3d4c72c746803fbfb5cf994cf735d8c8abef98367eab46ba30cc436e3f8fb',
 '/coaches/cards/support/grappling/warmups/index.html': '55fbf6942b88c12b52f08460b9bac59fd0064dcb815a74f40ff93cfdf708b666',
 '/coaches/cards/support/mma/conditioning/endurance/index.html': 'eaffd147ed05f981b4dcdb3c8793fb1739a76b8607e0cf2a1a5e48fba543ca5a',
 '/coaches/cards/support/mma/conditioning/index.html': '9d3107706c0597f3f46d8be2c46c7d97ea216c45079af5a7a324989f30bd7b3a',
 '/coaches/cards/support/mma/conditioning/partner/index.html': '880a722df74c18b507728acf829d9ae87b13e2f864a24c582f7bbc752f9eb388',
 '/coaches/cards/support/mma/conditioning/strength/index.html': 'a0d7280a0f0a5d2b0b143410853c9f8e22859b3f248e9b32fe069f0ec238cbea',
 '/coaches/cards/support/mma/mma-games/clinch-break-game.html': '8e598b832ae98f4ae3112786f1fd2ecf966950dfb9c0e8f69453214d36b1609f',
 '/coaches/cards/support/mma/mma-games/ground-to-stand.html': 'edd5557a6b9ea0bc6949298ab5108ae9001d166a3cf3b168720a9a46a76278ad',
 '/coaches/cards/support/mma/mma-games/index.html': '3114294cc264d17e3b3fa42dad768afbc542078cf9db5f015bb627a46f79302b',
 '/coaches/cards/support/mma/mma-games/range-change-tag.html': '1aef06c9e8af44c7a696b9f09f90ba132d1d384126af712ddf58ab2290155ad6',
 '/coaches/cards/support/mma/mma-games/sprawl-and-return.html': '890a4a6a5f715c234cf21bd4bbed2e1be6aa26e788028068d4e234682b5adbe0',
 '/coaches/cards/support/mma/mma-games/strike-to-shot.html': '55e165bc55989ab7018500a6e46655fac0083ada60e22c19e8c64c781cc75f92',
 '/coaches/cards/support/mma/mma-games/wall-walk-race.html': '5444bb54110c966978f4dc54f29747c4f400aec2df410cf0bd255874f5d83086',
 '/coaches/cards/support/mma/warmups/index.html': '0c360815433891f7bd7946b42aefe2899c6dce173872447bc6bdd060b4797c54',
 '/coaches/cards/support/striking/conditioning/endurance/index.html': 'e239588f4d206622014144824cce7c189b1011059af4486cb2c0f4f217167aaa',
 '/coaches/cards/support/striking/conditioning/index.html': '2ba819729bd01a59681e1dc9481e8400bfb9882582bc4219f63ff9884f092230',
 '/coaches/cards/support/striking/conditioning/partner/index.html': '638809f881d95edcfbc3064a959e0da98c49b81208d843536fd4a124bac130c9',
 '/coaches/cards/support/striking/conditioning/strength/index.html': '241c393cf96121a4cd36b63ad5fde8e6974260baec098c21ef809f9dc0a72432',
 '/coaches/cards/support/striking/striking-games/angle-race.html': '72f034563cc078f4bd467d2b648f9f37f5820ac7b16cd608546880e70128c784',
 '/coaches/cards/support/striking/striking-games/index.html': '973f1c1a7f8dcec9798206b47c164022e7eb98c9f0f473d5b57d6e4cef540a2b',
 '/coaches/cards/support/striking/striking-games/jab-tag.html': 'e9b24c162b1efc464265faf44c3545fa51905a581935b0a1a560a927942d1009',
 '/coaches/cards/support/striking/striking-games/mirror-footwork.html': 'e861591643427fc8f78450ec696224e1e8acf71d40fec6e516f59a75df37d3db',
 '/coaches/cards/support/striking/striking-games/range-finder.html': '697436bbcfe31580ffa31c91def448d36a5230b5c14101003aa4b666ab8e881d',
 '/coaches/cards/support/striking/striking-games/reaction-callout.html': 'a4529107f3ec02f1e4df923b6dd357dd66d00274764c93cfb6122c05de796948',
 '/coaches/cards/support/striking/striking-games/touch-and-move.html': '5fdf63dec00edb1b3857182e6add4d97c014730a54269680bfb4401c2d9b391e',
 '/coaches/cards/support/striking/warmups/index.html': 'ef80dfe43f8ebda4657ec7478130e2a5100f412158da96a00f2e9b3de2dde13b',
 '/coaches/cards/teen/p2l-boxing/index.html': 'bfd8eb1c430f28ad65b2c786288ac92df9879a82e875d3d7aac5f00c6585452c',
 '/coaches/cards/teen/p2l-boxing/t3/index.html': '238ec264a79b7d80ea0478ef2e25117cd030947155178261d7fa60bf52f2a268',
 '/coaches/cards/teen/p2l-boxing/t4/index.html': '2c7062d3452e3e50b5bd6d6f5bd6f314b7fa5c7fab55fa362c0a7d4719e3754c',
 '/coaches/cards/teen/p2l-kickboxing/index.html': '1dda8a554ac71b76975ba70037093dcdc323cec72775837a7772b1bf54902997',
 '/coaches/cards/teen/p2l-wrestling/index.html': 'e26fab352196f1c5382ca6ff63d1e220e26a4f7ad822236cd9a65caa4172b382',
 '/coaches/cards/teen/p2l-wrestling/t0/index.html': '010a614b20431b5b6b3a1b1346553f3ef0c768ec168a46b1d0e81f78b2e715c6',
 '/coaches/cards/teen/p2l-wrestling/t1/index.html': '358350ca4dbf39a0c348f0ae035aa0833032a8ea264903dfde50c346bd2cde4f',
 '/coaches/cards/teen/p2l-wrestling/t2/index.html': '7ff5374e6ea92090850c34ecc30d15e619b7ffba564a673635585409c8d6257c',
 '/coaches/cards/teen/p2l-wrestling/t3/index.html': 'a4f9467c5a418eabf1794de9c5c09425b15239c3fac4ae698414244a0655b12a',
 '/coaches/cards/teen/p2l-wrestling/t4/index.html': '7860e3e4b10ddae1eafecfc209ac24f2da65e666f5ddfbb962d2efb2fd21a636'}
def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 61 and NEW.keys() == OLD.keys() and list(OLD.values()).count(None) == 1,
           'Expected 60 replacements and one addition')
    r.need(all(r.sha(b) == NEW[p] for p, b in raw.items()), 'Candidate differs from approved scope')
    return raw

def guard(e):
    fixed={'GITHUB_REPOSITORY':r.REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
           'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':r.REPO+'/'+FLOW+'@refs/heads/main',
           'GITHUB_RUN_ATTEMPT':'1','CONFIRM_PROJECT':r.P,'APPROVAL':APPROVAL}
    r.need(all(e.get(k)==v for k,v in fixed.items()) and e.get('CONFIRM_HEAD')==e.get('GITHUB_SHA') and len(e.get('GITHUB_SHA',''))==40,'Wrong protected Coach release context')
    r.need(r.github('git/ref/heads/main')['object']['sha']==e['GITHUB_SHA'],'Main moved')
    run=r.github('actions/runs/'+e['GITHUB_RUN_ID'])
    r.need(run['path']==FLOW and run['head_sha']==e['GITHUB_SHA'] and run['head_branch']=='main' and run['event']=='workflow_dispatch' and run['run_attempt']==1,'Wrong run')
    reviews=r.github('actions/runs/'+e['GITHUB_RUN_ID']+'/approvals')
    r.need(any(x['state'].lower()=='approved' and x['user']['login']=='getathleteready' and any(v['name']=='production' for v in x['environments']) for x in reviews),'Independent production review required')


def public(expected):
    r.need(expected == OLD or expected == NEW, 'Unapproved public probe')
    for path, pin in expected.items():
        for origin in r.ORIGINS:
            url = origin + path.removesuffix('index.html') + '?coachops=' + str(r.time.time_ns())
            status, body, _ = r.request(url)
            ok = status == 404 if pin is None else status == 200 and r.sha(body) == pin
            r.need(ok, 'Unexpected public bytes: ' + origin + path)

def non_targets(rows):
    return {p: h for p, h in rows.items() if p not in NEW}

def overlay(rows, raw):
    additions = {p for p, h in OLD.items() if h is None}
    r.need(len(rows) == 3258 and set(NEW) - rows.keys() == additions, 'Unexpected live paths')
    r.need(raw.keys() == NEW.keys(), 'Outside release scope')
    plan, blobs = dict(rows), {}
    for p, data in raw.items():
        r.need(r.sha(data) == NEW[p], 'Unapproved bytes')
        compressed = gzip.compress(data, compresslevel=9, mtime=0)
        plan[p] = r.sha(compressed)
        blobs[plan[p]] = compressed
    r.need(len(plan) == 3259 and {p for p in plan if rows.get(p) != plan[p]} == set(NEW)
           and non_targets(plan) == non_targets(rows), 'Unexpected overlay')
    return plan, blobs

def callable_digest(token):
    # The inherited inventory excludes the target callable, so pin it separately.
    row = r.get(token, r.CF + r.TARGET)
    r.need(row['name'] == r.TARGET and row['state'] == 'ACTIVE'
           and row['buildConfig']['entryPoint'] == r.NAME, 'Wrong read-only callable')
    return r.digest(r.normal(row, 'v2'))

def publish(token, raw, log):
    r.check_identity(token)
    h, config, rows = r.hosting(token)
    r.need(h == BASELINE and r.digest(rows) == BASELINE['inventoryDigest']
           and r.digest(config) == BASELINE['configDigest'], 'Live release, inventory or configuration moved')
    plan, blobs = overlay(rows, raw)
    public(OLD)
    target = callable_digest(token)
    r.need(target == CALLABLE_DIGEST, 'Callable differs from verified release')
    evidence = {'hosting': h, 'functions': r.functions(token, True), 'rulesDigest': r.rules(token)}
    writer = HostingWriter(token, b'', config, plan, blobs, VERSION)

    def check(expected=None):
        r.same_baseline(token, evidence, True, expected)
        r.need(callable_digest(token) == target, 'Callable changed')
        r.anonymous_denied()
        if expected is None:
            r.need(r.github('git/ref/heads/main')['object']['sha'] == os.environ['GITHUB_SHA'], 'Main moved')
            r.need(r.latest(token) == (RELEASE, VERSION), 'Live baseline changed')

    check()
    log('VERIFIED_BASELINE', hosting=h, nonTargetDigest=r.digest(non_targets(rows)),
        oldPublic=OLD, oldHosting={p: rows.get(p) for p in NEW}, callableDigest=target)
    candidate = writer.prepare_hosting()
    log('INACTIVE_HOSTING_VERSION', version=candidate, rollback=VERSION)
    check()
    try:
        published = writer.publish(candidate)
        r.need(published['version']['name'] == candidate, 'Wrong publish response')
        for _ in range(10):
            live = r.latest(token)
            if live[1] == candidate:
                break
            r.need(live == (RELEASE, VERSION), 'Unexpected third Hosting release')
            r.time.sleep(3)
        else:
            raise RuntimeError('Hosting publication not confirmed')
        actual, actual_config, actual_rows = r.hosting(token)
        r.need(actual['version'] == candidate and actual_config == config and actual_rows == plan
               and non_targets(actual_rows) == non_targets(rows), 'Final Hosting differs')
        public(NEW)
        check(actual)
        log('PASS_JOURNEY_SUPPORT_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=1, replacements=60, functionsWritten=0, recordsWritten=0, rollback=VERSION)
    except BaseException:
        live = r.latest(token)
        if live[1] == candidate:
            writer.publish(VERSION)
            for _ in range(10):
                if r.latest(token)[1] == VERSION:
                    break
                r.time.sleep(3)
            after, after_config, after_rows = r.hosting(token)
            r.need(after['version'] == VERSION and after_config == config and after_rows == rows, 'Rollback unverified')
            public(OLD)
            log('HOSTING_ROLLBACK_VERIFIED', hosting=after)
        else:
            r.need(live == (RELEASE, VERSION), 'Unexpected third release, no rollback attempted')
        raise

def main():
    raw=asset_bytes()
    if sys.argv[1:] == ['verify']:
        print('PASS exact 61-file Coach candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('coach-journey-support-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
