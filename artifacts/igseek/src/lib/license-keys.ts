import crypto from "node:crypto";
import { TEN_YEAR_TERM, LIFETIME_TERM } from "./subscription-term";
export { normalizeLicenseKey, isValidLicenseKeyFormat } from "./license-key-format";

export type LicenseKeyTier = "pro" | "ultra";

/**
 * SHA-256 hashes of the one-time IGseek Pro (30-day) license keys.
 * Plaintext keys are NEVER stored in source code or client bundles — only their
 * one-way SHA-256 digests are embedded here and checked server-side.
 */
export const PRO_LICENSE_KEY_HASHES: ReadonlySet<string> = new Set([
  "020f5a91944b6b4e47a23aea9d1854ab1f319e5300ab767a8a9d1587a506770f",
  "b96f0424ccc5e0a515afac60342407d0af783d922cd5b8229a348ddf62924e15",
  "9f9eb11a85141d185fdc650bba4bd912bd91563401ed6cafe841c48ff562bec4",
  "3745d38f0a1d06e3200742ffdf20ddf693e603d76d7381777aaf49ea4a265fd6",
  "b7a6e8bd1b09822f9be427b9621a5069b0b0498883ea7cb22c711df1d1359942",
  "41871d6a67029397e54a9b478c2551cfd60a7c9b113d0f7c3e7c2205f1a0dcdc",
  "dfd85ee460b1a4521de00cd9761635a63b46f277e2c5d0c7647832802ebca693",
  "642791801ec000a2c65702a2d7917633d3e7cc9349675f4d8b6c1b8d6d34db2e",
  "c258ee7056cbfb20eb24492165c486d3bd3a5cee0cb38cc52fe16f552ed6193a",
  "80a65375431266af97f92705fc36591a390a08581b9c1cd90b6a399530461918",
  "35dac869bf693e96c1a87978b867c6e8b85ef812e5a41f1a157e6df3c7c5b6d5",
  "d77d4f302d6c796497b2a4dd8707af9361546c90d65a82af66cef23899b79c35",
  "075e8f422127cdd32c172eeec1cd7ed753ad62883ae8a40e24c5ff3f479d4cee",
  "2a1a696847d07262c2e1e88eb9ab5cd554cba68e9aa4cb409d46a38eed0b8d0a",
  "1936a96804d02c8d10c9a14c86584fdcf2f0ca908ec94c32be3e0bb4638f997b",
  "89373d892a3a441bc774bc3d1df3e95bc3ad2347c6bf5103bfc81d97487cc8d6",
  "888cd7e2643c2c0c6ca13d890d3075d06043ac5a2739bfa0c12d8d090978db71",
  "f1df6d3e6227c357d2ff164f2e17d4ee48cd9679f1189fd9f086710a1d787cff",
  "58db087a0ccf567c1f6757fb7d4ffa6940b35d9d9889a7eae00e555f19765d05",
  "2e6ededcea915fe9805fea1611e45beae627bdccd2fb6a0f88231e147b33b14f",
  "43c1cd7afb48baaa5922a6797aba243c37e437079a82da6944e828943b0dd793",
  "17165a76aa7ad1953ff145378a4e4679cd78e45d9647821815123d5017d3ae3f",
  "8db3268f34eba7ab6539d771c549c8d2b55760060372f54e898d53879dc596e8",
  "40acc6ff9a287b5db4072e5c262395f7ad874f983d90bde51abee02ff5cf51fc",
  "7ede6deddb58b70b4eb5dabaad7f3d0d2a871fbade751a3234f8330c6a57e966",
  "ee4cf3456cc9d6822b0694c78d3f8abf2ece4bce4e5c6b044a764bca137b5595",
  "9b0581d0c1b29c16ef6aa4522255dd8782db096965be3fdbdda851966db01803",
  "693ef738e317e86acf21d33cdfc8acdb017c354a30028a92d9eadd0a2e288ba9",
  "cae1470ddb50ed571bbae62983860032c260363e7aa031e74d44a24c977d1101",
  "bb4e1c74f6c2657e9718462273ae3e1813d0ca8389161389ecc5842761fba36f",
  "9ae1168db3dec321a2e764d0794897afe686e143dfedeb75526472d76c19aabc",
  "1457c3a5b5b3b53bad6719b5ef520b8b849026730d78ebe8fd2f7b52afb4568e",
  "44f3ef6c714019de2e46120a94e5bc9ed3059b5025ca03f96625141b1385f124",
  "127a0199fe5cb30337299bf202a7830cfbf1134319e04838f96da6436e2f7bfe",
  "fb1d958ebce6fcab954b40a2a22f9f520375e79880bf88878a48e9fea29e1783",
  "df25bddf553f99934262007c094f4a1d392722d8ab59cbb347545f4f5257a3cd",
  "6fbcd4ee986e2af7e70b2808262bb312e6d1480d9dc2ca6cf9440d6d811f07f6",
  "acf01f9113ea74d0d3e559d35f581b0ec792311c28165ed51596a6899e17425c",
  "dec74547864e9a9bf669f1707bb21e1f76b475b6f13726158659eb30d285b171",
  "d7af34a728a7f6f5a7ea1e70f4dcfef98a277a51c5beb9345c0693279b744ff8",
  "9d9e1145f92f322ae0c22b5c76dbe3753fccda643da5ada7137743716587ca3e",
  "92fb6fc2bdbcd5556f097410ec359e451d1ee715d27472dd8d2aa6d12c2e208b",
  "cd6dd827051c6058c5a4a47696b05c86f4da483330ee73d72bb5ece527199906",
  "0adaef9c0f56a81b76b0b9765675c68c4fc8c4244968af09f6a87820f4bb7c3b",
  "8495b8ce99c644d6b0ad4f6654247059909e47978bb13f8019639f9fcf9f3dd5",
  // Batch 2 (20 keys)
  "271bc75c6bdf61cc52f4879bba1463fb0636ef0ece7ab0b3059b447467c0f4c3",
  "7676e0b5fcd457f8367913983b156429b4ebe0352bcdd7a39dc7c994e6397e02",
  "31e1ce41284afe8ab14ed00990319ee74f6f4e4985f742cd9d88354128ef03f5",
  "ca5116bb9bdc58b22a1dee89a7578e7e812af4604635fcbe76ae53f02dab39db",
  "e3e7cf05ece7bedb80b646cf907f93d90523027fcdd25c171ccb7d4ecfb87050",
  "7c945905fe09fa1ff1d04a6000c08069ae837b1ec78836b36a5779f21b148425",
  "f20aee7fec676c1cb6d60191eecbd3f7937ba11354cbf82d7f7ac5fb53b4b3fc",
  "010ba306853a5d0fb0f68bcc437c45043f328f3951c8de8a6b5c2cf85922b0d7",
  "83e038252f03241f6dd0c7a6e85f49db6b2d68da8b243f83e6765aa8c005f9bb",
  "3c7be0c635ed362ab8515bc2fbda8077b19e26daebcaaafd2af8cb002a237ff2",
  "9908cc7f3b977e7c5b24fecf2932b9684c5aa54eb379a22575ba4bd55d09ed3f",
  "7524b7e0521dc3413b475806b93d8f95ddee5d5db067018e8a6d508a7c6a20fa",
  "9b73f7f2012dc9e9ac224d5c29d25720f6ca003c2dc5f376a8a1d5e3c0823614",
  "223de863965f30482c09d98797297dc3b50f0de53b9e5f2a6118fcf3c5120092",
  "4acbe724217d635ea35f9e2fde1d4fee7c430388fc32e1ef2af2234aa3e3cf12",
  "dfb5cffc0449c81d3e2b4b6f36565aeb3ec591ca6a36a187d1866487f20cd139",
  "3c8733b968f12e8c5398c20e31a9c6e978e26cc343c01e12e723fff3f909c370",
  "537f2f1dbf58831cad4541ec41a0328128adab0e447b1d90252ba4895cfc6d0d",
  "9b498c3a7d2d85431279748cf5ba44eed1f1c972acfc3e2f89368c67065742e1",
  "f1a9da37175d727183a6119765b8c00c2841802877731510bfac3ef9105f6e43",
  // Batch 3 — 45-day compensation keys (4 keys)
  "ad75e42e4e39a7235b591785fe7a49a60deea832f9f5bc56b1b04e3f5c4eae8e",
  "8b786e3b921ba0f7306d9156ce69d2478cf9d494c9f3e473659bac7defd0bbb6",
  "d4f3212ee2393e04925f4559f0f9509f3faf3062501b76784f784f1a5a8a6c16",
  "58da20c53be8fd1a592ca6c81f804af2299399ecd32745c66ef43167205cd652",
]);

/**
 * SHA-256 hashes of 45-day IGseek Pro compensation license keys.
 */
export const COMPENSATION_45D_KEY_HASHES: ReadonlySet<string> = new Set([
  "ad75e42e4e39a7235b591785fe7a49a60deea832f9f5bc56b1b04e3f5c4eae8e",
  "8b786e3b921ba0f7306d9156ce69d2478cf9d494c9f3e473659bac7defd0bbb6",
  "d4f3212ee2393e04925f4559f0f9509f3faf3062501b76784f784f1a5a8a6c16",
  "58da20c53be8fd1a592ca6c81f804af2299399ecd32745c66ef43167205cd652",
]);

// NOTE: duration codes (D1, M1, Y1) contain the digit "1", which is outside
// KEY_ALPHABET. The format check must therefore also accept "1"; authenticity
// is enforced by the HMAC signature / hash allow-list, not here.
const SIGNED_V2_KEY_REGEX = /^IGSK-[A-HJ-NP-Z1-9]{6}-[A-HJ-NP-Z1-9]{4}-[A-HJ-NP-Z1-9]{4}-[A-HJ-NP-Z1-9]{4}-[A-HJ-NP-Z1-9]{4}$/;
const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function getLicenseKeySigningSecret(): string | null {
  const secret = (process.env.LICENSE_KEY_SIGNING_SECRET || "").trim();
  return Buffer.byteLength(secret, "utf8") >= 32 ? secret : null;
}

const DURATION_CODE_TO_DAYS: Record<string, number> = {
  D1: 1,
  D2: 2,
  D3: 3,
  D4: 4,
  D5: 5,
  D6: 6,
  D7: 7,
  W2: 14,
  M1: 30,
  M4: 45,
  M9: 90,
  Y1: 365,
};

const DAYS_TO_DURATION_CODE: Record<number, string> = Object.fromEntries(
  Object.entries(DURATION_CODE_TO_DAYS).map(([code, days]) => [days, code]),
);

/**
 * Pre-registered Pro key hashes mapped to their exact duration in days.
 */
export const CUSTOM_DURATION_KEY_HASHES: ReadonlyMap<string, number> = new Map([
  // 2026-12-23: single 15-day Pro customer compensation.
  ["8a76e67c1fe439b38c24ce98cdfcf03985c83c6854663523ec70c52ca8a7caa1", 15],
  // 2026-12-21: one-time Pro keys.
  ["dd21e18955a63fb4a75010b951d467c0814b29bb528deb3c1b03cda0f61c0fa6", 30],
  ["88e8e19b3be2b63cf320de4119ec775476b8599e94fd99c0e42129192f507133", 30],
  ["7300e8514a2bc4cf7f73558abf901d0ed99468237e3b559884b27bbfc2443943", 30],
  ["f18a02af288650fcb608e8f5af3dec114e5c24b5c35fac87184e4fb49246bbc2", 30],
  ["4a73ee77242325c0b49fc79132e9427607fc25da8b051e57e3512a067ede319e", 30],
  ["c95f3ea9ce703103dff9754ef85cf3c0c6813bedf0a53bfa1ad1062499fbab2a", 7],
  ["8f3ccce8cfd9b1099bec44b5d01c99338c51abfef520a27a5b1c317dafe084d6", 7],
  ["0ea42f1a739ab6bd45eabe5bd7a5cb84df3807624ef4450a11a30f1e84ed5399", 3],
  ["c1c7a8d23f0e76071b96a9620ab08668d72935b4f08a7b86e83ed437883b5301", 3],
  // 2026-12-19: eight weekly Pro keys and one three-day key.
  ["44ebffc1650568ac2c3a433e19f3619f578260ccc1861d8af9acc974dd9f5345", 7],
  ["1c33a5ad82f94314a1fd75cbad5ebf38fd46ee2d36abb9665742aea1605b2904", 7],
  ["0e63742af80f86f01e427d0df825ddd4fcba47f6ba315cf5e585e29274bcdc8f", 7],
  ["dae2375017a64cae86184791894b71e3e8ce70a19865e0cef325b8b49428b4d1", 7],
  ["44273c8185e654d76b603a3cc454749050d44285777ac7f3e06542a11676bba7", 7],
  ["3ee5a89462a1e33a3534803dcdedb3c7a8e3c50c18e7f1095128d1db9da363f1", 7],
  ["673f1ff6a91a1e85b3295c50fa85548b70ff8538bbdc65b00f02329810128ca1", 7],
  ["6af7d8ad73dbd1161b8a71203a1470a2489e11c52a31c4febda49c665ee83efc", 7],
  ["4936eea4ea23deac913477dba73e6ed4c2bf95fdeee7ab556c41249936cd9546", 3],
  // 2026-12-13: 15 monthly and five short-trial keys; SHA-256 only.
  ["8977b5108e06dce957c6ab23f02734e5252fc4bdbdf2d6c9349fe97fc37a983e", 30],
  ["4c4aa1522426a094446d15726172083736eb8c18a8cb4c86a8df2b2f3e6215cc", 30],
  ["8a17dff97cbab0a096650705c24fd6d9430def0f601edea513434cb4128bf1c5", 30],
  ["ae91adce5e97d823e594af59496612f26fb2346d0f8af4b77b0e9d79f119c462", 30],
  ["1d39a6e45828c32ecf2cf0ace6118f7281868dbb25c026c0c3848c64084f0713", 30],
  ["d4cf8845f0810c1e1bec9b4fd5d9a62d3bab16def57c0af7add9db9334059fce", 30],
  ["21e7dc0ff92ceff671f17b1482a0486ea1ce2987392b1cdd0dc61b2a1617622a", 30],
  ["95fd9c338b2e3e2b178865b712aa4ab522ecf544d2800d9f248753850a8d5011", 30],
  ["280e1ffdeae348c7aaffe8b6300a28d5b74b3931fcf198cc2bed522a4894cc55", 30],
  ["ad6d417a69065fd7f5c529127bd377fa2b6cacedeca64b629ae8124111b39d3b", 30],
  ["783adf9dd028f8ebf8d1603fd4217843ac2ae2f18e3f1025f953dfd90aa75796", 30],
  ["64ab8b8cf200108b459cf4b9fc2bfd817b2eb7988eac184a40811dcac39b02d8", 30],
  ["1236632772b6aaea5af4244a3b22db46fbcc9f71fd4b342cc0425af4c30b3438", 30],
  ["5620f19ff2f7c2e3718f2d6e1e55832b907d43cbc69b9366a81c14d73a65aa0c", 30],
  ["80bbb9c7a322cd1cfe6171af28cb4a4cddee5e01ffe2000430e152a4e3e8d1be", 30],
  ["00422c6810140e9a9a479ffd2f7f4b948ce4312f3023d464c6ff2060e321b96c", 1],
  ["ba598c9984750bda2242fe3e18b838f11bbebdf142ea17caa1e78add68b74f3a", 2],
  ["3893ee1d8f75027ba3852cc9122a240bb5e7190f4eb628bf2c3aae390de40e00", 3],
  ["17b72a6f66d038fd799648accb6dccca1da9728f0b54ce45fbdfe5ab267f0e44", 4],
  ["23e4dd97df80bc934e0f4c73fbccef3686267fe554f68a92289c91acff621de4", 5],
  // Issued Pro keys: 30 monthly keys and 5 short trials. Plaintext is never bundled.
  ["95fa037baeebc6545aaed7e2995aa35eb483efb61657473e823a7b71ebe73690", 30],
  ["b80d01864202ba0f6d8fad48d184fdfd2cc8c2bada6af29f5e8b4b12e031c3b1", 30],
  ["5f411109d1788f348507e948684316a1421ceeba78ce2737d2886dc05bab6d01", 30],
  ["eeea2d0c788a18184f6ed62d20d0735d0c3a57daaeb5bb14d4540ceaab6df9e2", 30],
  ["2bba759e0cbe685b764874ac960b9711407711559e7153cb639dc4cef1e34534", 30],
  ["60a25202ab39b5aee8bbae01b5731a3ef6bf7daf6e8e492e993b1d5d74dce90e", 30],
  ["25f792713cb3c328ebe187bd1ba30f2b6d89c5a9e6bb3e92cd836055dc3f0f1f", 30],
  ["5140a96cb0dc8992552b3ffa460a3d8d01213c9ffb2dcef70ecb7d7e45075d9e", 30],
  ["aa3b833be7367f61e281d2e3a87969bf9b8d440b8214312d7a444b4866d44cea", 30],
  ["466ead6782392110aba524bfb90f5795448613bc8701be370e4f01f3a0ae2413", 30],
  ["8a5995e3e5d8257687da36d3246bccd152485f4af5f0ff36aa947c1bb35a45d2", 30],
  ["df3e90622a8ce157cbcd55090d7597f891fb26b3ac1506afb243f33bcc59f41d", 30],
  ["3148cd64c7ff7db1d333fe203f52c0be0ae5e7a435ac7a7ccd9ff0e16cf06bd9", 30],
  ["5b654c01b2f9ef3e8a53eb4f0dd3252975c7831f97b02969bbaf3cb621b9421c", 30],
  ["6024cb2261be90946a679ed4aadfae785a3361aa3255dd256bd2300d8062fce5", 30],
  ["45945a73d24edb488700eaf503581c2f113cecab0bbf8d4aacb511ae24c5edbc", 30],
  ["3cc5bad252a36b2cc184957c5bad947eba56bc38b58a41ce6895a98e52173940", 30],
  ["8a04ce0f9e5535028b15c616e7a0eacffd2451d5a7cab1d841e8ef1e94794179", 30],
  ["7c35b9c6cd7d51ab17e6dbe38d543a40d388cdc3fe900510738dc3c8ebba418f", 30],
  ["c36af0a058caa5a2f425d464ba1698e61c28e940764319ac449aa9237c7e0fd9", 30],
  ["0def153136095df6f303185bd55aa7c8f795b17e81ca2bc6e47f465ce08215cf", 30],
  ["8d9769177274f7282fbf539b433e37ceeb0d370d139fc5006c95cdeb141ace6e", 30],
  ["7fb864a6c32c945fe78fd901e4c24e6ed52c9b06e91a9b276945b9a2d53a3e9a", 30],
  ["fccfadcea6a331daea8bc57e34ea9b4628eb2dfd45e8c97a9d1fa627e2b1660e", 30],
  ["eaa3698d42489b37c98177721922e722bd2ba9de71ff268df282baeaee35da3b", 30],
  ["4bf360be75dc3bc6786eab060e59b58d4439e1da5c244ad57caba18c14fa6034", 30],
  ["252646b7b8f76fcf29f5ea1c68896b22933be35018ae3ba932c94e0d6c138ba4", 30],
  ["2c091e9946ae7f8106833407cfd0dd5d58837fbb67b208a6dbc74e2017df2df0", 30],
  ["a0aacb772d205d138fdc6e8b451a7e2ee3a56a847bc1419c9597b6a48dc6e182", 30],
  ["2ec2bc0f5c9ad7173c5d6181d57ebb4072e4b245aac5228a45a8213f6bb7cf41", 30],
  ["0e7c84bc13eb3ba55537c2a5f1d7b89a93d06fc162cc735b0b496a15156d4f64", 1],
  ["9d51f9fb4676714dd50754be2de21e4eb4802c0813ecf3abbfba6421e362da96", 2],
  ["c0e1d115464fe3c678ddd3a0826c9080f61e7d525e182035c2e9ad7923cf2174", 3],
  ["06fa1945b44e220b87bbcaaac850489445c146e0fb61ff60e69b3f7487d60abc", 2],
  ["76dbb13f3e58dc1d905441bbec454dd68da3b85951c7c0ee681e6fac4bed9c8b", 3],
  // Community gift keys — 2 days
  ["00fd98f7bf532d5e4bea687053a4dbb42cfd48d6d8828161cb8d6a08030e93ff", 2],
  ["0a17af30abf837376db353a1c75c35a4341b70d61bb052baa7ae138fe09f681e", 2],
  // Community gift keys — 3 days
  ["d006ac5be45627e4113a7f46e721d5829a942574d8136f3f8bf54a71313714a4", 3],
  ["e05519909583fd53dab55f11ba40843b2c51f35117cb3379e6ef9d81c44939fd", 3],
  // Replacement single-use 3-day key; plaintext is not stored in source.
  ["0fa6f73e45472fde5c1e2549818b9d357ea7304988c65d25806ac783d40aa5aa", 3],
  // Active 30-day Pro batch (20 keys)
  ["aea933ec892c6e98ed0648879e8f5125b8d1e3de2574f8229410451e2742401f", 30],
  ["355656fe5759948eb3d3eff5795acb1225a016b8c6b0e027cf4439d850f73ed5", 30],
  ["6b761f40b0f94270c9a1674f14e68750bb722b16a14171f042f108ffbb8c7241", 30],
  ["fd82cee3302a47ce7ca52be3ea02e61ed60d40cd5b72eb0c0bdbddf04427177c", 30],
  ["dd37e6563098f75da5159ce9e1dfeaa7f1f38d9caa7a14bb154167ca76b2aa1b", 30],
  ["b5e963967e88b1245f72f31f4c464d640dfcb0baf5b26ca49bb5d2f38e83abcc", 30],
  ["56662e8c769449ebf610be74f3ed919147eb40123b5702d6dd72e769984edfb6", 30],
  ["01b6375fb1df0c643e8c98e6ffe38cc65d29e91a47cd98cec1f2112679b6fc3d", 30],
  ["0870626c7ef0c6bf66eb22c6dedf129f6115f2041debb82a9a9c331dea89a535", 30],
  ["af7497934b6ab5eff5d2e3353fa070b320051fcd3871db06e2d7b24ebc87af6a", 30],
  ["9d3821c66418ddd790c8452e6cc2ad5373d9f3232a51a9d9962a7e96251eaed0", 30],
  ["565c8e3daf3c311711257483f0c1030c99066f7bce0fb471ba8bd0e5fe1aa442", 30],
  ["a8bb6fca53bb83a0f2862b9e3caedd2d6195ff6a223edca32b61bdc724efd08f", 30],
  ["908a3ca05b1002d98b5cd246159bc56a6173b01dd0b94935b1763021a0ef6dd7", 30],
  ["64c0a62e5dd38eb6fce0028a67a3dcaa825f677360d0ed5ab9f3acbca7797d37", 30],
  ["d2443818397d422fe8e5ae5fff54284eb252c934e07ba97ea8b0a218910c2fb2", 30],
  ["b4c0793ebc449bff11c5511a4af5b2e87c57ad946c9dc2db1391741c961b8e5c", 30],
  ["0a1b7dd02fd20fe77b85804d266d1f945260b81ad9d0157330dd7932debebdcb", 30],
  ["06fef5af30f70e1642fe217c94eb96a8dcbfbb7ae79847d34197d9bfc7fdb7ac", 30],
  ["a89177e988708962effc0b552fbb5067954d982c3921b89b954bf03e9aab3fa1", 30],
  // Active 45-day Pro batch (4 keys)
  ["3e57bea1e810b13fd1f7c2b3b2bb5ea2d1f2dca070e27cad34223230e4dbdc3f", 45],
  ["410356e0f810e1b1f727d67f34ffba4e9e8619e5071511c5d51664a1a90104fe", 45],
  ["31b623ef882d332f36a264ee6cd7d43367ee8bb9dd653ff17e3a2d124c712eff", 45],
  ["7ac600c3d38d6ad25fdad02931dfa15ea685e9b9016306beea92c69d71ca7cc8", 45],
  // 2026-12-16: 10 IGseek Pro keys (2x30d, 2x2d, 2x3d, 2x4d, 2x5d); SHA-256 only.
  ["f9671ba6699828feb5dade320bcc8ab877ec2c931862bbdd9573d180236c612d", 30],
  ["649e22b5716b89ef74806d7151ae053fcb27a423bee7e4e450fe1193904971a0", 30],
  ["7e0304d530579d5d3aff2b2876d57c1dc957061faa3915f302ece3d46799fdbc", 2],
  ["97babe1cf5a88b27985bff7a1f46a873cd43caf307fae7cb2ca6854d0d503fde", 2],
  ["43f32b16a2d40f70094e5db3dfb6766672645530f70079d36acf983618d51195", 3],
  ["ebe47107c3ead359e90e31dfb45c7cd4b046d0fa352382924000ba174a5e906f", 3],
  ["2af13a77feeee311ca7ac15b9614569edd21d0d7c0326ac90fb50fb693b79537", 4],
  ["d7a47cf56232319a0295e1e6c248ddda8117231966b1122482e2d757c71fe641", 4],
  ["a0c27dd46a7921484566ea81008edbc261fc7b887a8b17f6b74921375b12f275", 5],
  ["31c9e0014df2014f2451e9851de307ecd40b122b6ac802638880b28925b06e35", 5],
  // 2026-12-19: 15 monthly and 5 short-term Pro keys (SHA-256 only).
  ["3f0d18c4771a6d7eef35e4cf995c21e93a681ac3b53438c3bbbd0ab46b0e7683", 30],
  ["833d30181a7476f01a2e21df4dcbb2a438faae5dc7fb60b69fc622be1fac4cd4", 30],
  ["2fbb1f7fa377819029631ad7918226ac87ca89c98461e0dd468a17a71626df71", 30],
  ["359b7a23b77524b20c6f56f7693197dae835c86400920a9a6bb5b18501b9dd9e", 30],
  ["020892d95a54656fb9af905cf5d22004f2270fe9a1d11bc9dddf088cbcba3aec", 30],
  ["60bdac13daee2bfa7a31981bb8b9c49b2efcb3a2d739db45ad131ee1536e9de0", 30],
  ["4b6128f5c5df49c2a3dea47c604cf54cbc0d62d685fa0d27f2faa2a95c3f1e17", 30],
  ["53bf0482a4b0911493543103edf338cedcbf8aa732c08435fd0c5e5da1d5ac12", 30],
  ["8026b7bdb184e20d6ed9e9b527d97c462b41de02e1dddaceee56cce5ce896659", 30],
  ["6398aaaa46470ba4dc5760012498946f15429f0de7fa2a7473d7940e614fbd54", 30],
  ["b1a9ea151e9f1c24368231bcedf13c492b83c57903bd1cdfa26fb0a09b9c7a79", 30],
  ["de6d77d6a0b1992db3922f5c64342ac990b5826f99f22dbd679efcd36eb60e9b", 30],
  ["57b3025e0bb852a40c108ee2fd907bb7a668add2abc359d1638028a54c4e7866", 30],
  ["30ccbd207e77c7aa0c0d3cdeb17851518a4370e50c2c3f8aef0dcadfa8973ae2", 30],
  ["4180a56881680e40955f56f1fec14457e0aef56e55ccc10a968ef7df97bdd559", 30],
  ["91459cfe1fa3dc1e2fce6809a6b3575e90ca865022e2e86fa9849eda535ea73c", 1],
  ["6aaa44aeb12fece37fd97fa6a2fa8b959e4460160c0aafe6fb234c8dee381d01", 2],
  ["6773b6d4de2b30ec2b321f3d67d1d9ebf50922434f5378dbcf0d74c374b514ee", 3],
  ["810ebe0f7ffcce2cfca480d9bea1392859240659c3f0fccefcac2d041e32e170", 4],
  ["6f6c14a65234ccebb9be8bb297da8898596fc17f744d047d4ae788bb981c7a7e", 5],
]);

/**
 * Pre-registered SHA-256 hashes for IGseek Ultra license keys mapped to exact duration in days.
 * Plaintext keys are never bundled in source code.
 */
// Owner-issued gifts. Bind each license digest to one recipient digest.
const OWNER_BOUND_LIFETIME_ULTRA_HASH = "5483e9edd78736113cc132002c572d591d3f763cc53c1e380152e0c84c4d85e7";
// Compare an exact UID hash without publishing the recipient identifier.
const OWNER_BOUND_LIFETIME_ULTRA_UID_SHA256 = "241c331b78b7046cc147bc2bae7dafc05490175ed5528390f821d6ddbc19cd36";
const boundGifts = new Map([
  [OWNER_BOUND_LIFETIME_ULTRA_HASH, OWNER_BOUND_LIFETIME_ULTRA_UID_SHA256],
  ["16772a8203c25957761a4ceae991fb971f533fffaca803d6ae195f8c85d75f0e", "24b32b619f0486b4ed3c92977269b5319bd477e40cb48242d46dbdffa2f1b804"],
]);
export const isOwnerBoundLifetimeUltraKey = (hash: string) => boundGifts.has(hash);
export function matchesOwnerBoundLifetimeUltraUid(uid: string, keyOrTxn: string = OWNER_BOUND_LIFETIME_ULTRA_HASH) {
  const digest = crypto.createHash("sha256").update(uid, "utf8").digest("hex");
  for (const [hash, owner] of boundGifts) {
    if (keyOrTxn === hash || keyOrTxn === `key_${hash.slice(0,12)}`) return digest === owner;
  }
  return false;
}
export const isOwnerBoundLifetimeUltraTxn = (txnId: string) =>
  Array.from(boundGifts.keys()).some(hash => txnId === `key_${hash.slice(0,12)}`);
export const ULTRA_LICENSE_KEY_HASHES: ReadonlyMap<string, number> = new Map([
  ...Array.from(boundGifts.keys(), hash => [hash, LIFETIME_TERM] as [string,number]),
  // 2026-12-29: one owner-requested ten-year Ultra key. SHA-256 only.
  ["b9752ff3063cafe86a41cd153f645898a54c572d8bc2b68ef5f668cb31d89131", TEN_YEAR_TERM],
  // 2026-12-21: one-time Ultra keys.
  ["528d3fb2b7d8c6c36d8bda2b2c2d6b17479177ae060ed24004642d5a76903276", 30],
  ["94d69c6ff3cd74b7f26a67d4bfe4a66501d8a89e74d11acbab91201fbf385315", 30],
  ["d3ffeb6a43b6203ef4695cced748b60ba0dfd2a731ac2fbdbed9cb5867d07830", 30],
  ["d4c559cacd02be89620c3d28e6f551f572e1d44be3401339b5934d9c8269fa07", 30],
  ["82ea6a15cd2d6ca4971dc2dd27d91588cd2782b81588775b97b3793537696000", 30],
  ["ceefca6f0d1ca5e1bf8d5eb0e7094f5ae25a49cd2172d2db8cbfc5fb0746dd14", 7],
  ["c6ab9cccce0fd9dbb47e32551c43e6f49b19a2af308655ae862c43e1994a460e", 7],
  ["cae8da4167817e65f1a47fbd5646cf5f39d3121143758d45d14b68a869acce7f", 7],
  ["4bcb9dab23c32358b5decf6db5ac06a9588986ea1e8ad2a0d0115d77e9021270", 3],
  // 2026-12-19: eight weekly Ultra keys and one two-day key.
  ["9e6b340055c406e3b93459754465e58b70da251e0f9b9715c68b9dd7db637ec7", 7],
  ["3abf3154a169a2c5b847cba928a134c3e2db13f04325f5ba16c85281dafbefd3", 7],
  ["51b4e58b6884df1f450b30972ee69615bef88fbd4d2d0d1aa46a5beacbd104dd", 7],
  ["9ae22963b25a58898a35faad1ecd3bee1a7c889b2c117db126ddb0cf0c87fdd5", 7],
  ["422ba2061303a6fcc91d9fb8e5e5d78304df36616d10b53af00dfdc196cc1c4f", 7],
  ["8160531c17f340f800c6376d797f986397b4522a931bb80138670c59f48e2ffa", 7],
  ["e76c2596470f3ee5b96ef00915608745c8b9fbfc78e7d69cf2f9ae9ee77e18ac", 7],
  ["73f107fa8f5244e3b30d9c25e89664ebcddd0cf436bd01edc9ae039840706678", 7],
  ["c028ce95a6f5016bb235a045de54283dd7497e82da7723dbfc85cd3d3f886748", 2],
  // 2026-12-16: 10 IGseek Ultra keys (2x30d, 2x2d, 2x3d, 2x4d, 2x5d); SHA-256 only.
  ["47a35fc74a32325be1d459b29247778d0e14baa4db95dc0271b858906aeaba34", 30],
  ["c74dcb11ba3269016f603081da6c74eb4ffaff2cf5d03a0590f6505d1c998c5c", 30],
  ["44d1af7effcee6aae8377580b86d15bb2acc67ff2d088094c911ee3daaadf226", 2],
  ["dee655e97cd55ab11759561a177f2908602b7aba2536fb03245951e131c89114", 2],
  ["21f1c304ce1fc7b4e90363fb373fc6e3166082fbac4abe35f884574f8cb6dde3", 3],
  ["04222b9efeecc59d08f7f346935494ec20fb7d2ee5b388b09fb780be7cf42c76", 3],
  ["c5b0bbed2442e146cb71685cf09c5d2e153fb72775cc188faf02a302553e3d3a", 4],
  ["e67c08d8cb0554f065264bb6c5d356edcc68e6f8848027d639e446358bf61f75", 4],
  ["5bb392135a83adce9d617b636b0dd7e6e2b0fbfde530fe8fa91bf5b8a5d797fe", 5],
  ["608e227f6e503fca6ed932e94fdbcf115136bd9f4750d6d978ee15cfdcddd4ea", 5],
  // 2026-12-19: 15 monthly and 5 short-term Ultra keys (SHA-256 only).
  ["b2e0c57b0a3caaea5993cc2916b3bb709f6b633aec16fcb62ef925589912c33e", 30],
  ["3e382fbafd86159c077ce2f58e6a9913b48f3594baf22c5a4ed1ad26e17cefa2", 30],
  ["0d88fa4fbfac24fd9fbe1a3c987c840c033a92c98904c5f2dc1d8aafdabba2a8", 30],
  ["59e9f425c8ac0f81e7dd3b91a8bad7e92809b1e20bd059ccf87332e3dc609888", 30],
  ["2ee1c2fe5377969360ee4542df513264efc1e7b16956902c999ae69b17c6fe74", 30],
  ["48ea77b440dc3fed897c86a11851b7ced502fcefa1eb963c9ea790dae6d51e6c", 30],
  ["23c27bb8023a17911941fdb07585a8a3853125fb1a5fa5fc90c98197da13a44b", 30],
  ["ea10a51ad661bdf84a4273c76f531f3aff9665932d9c797b5b21b505264c009d", 30],
  ["22493853f01d7e805cbdcd02fa24fc65ad664c06cce3e02853820bbba7662d38", 30],
  ["ef5392e6cd0aa759088d2ab725bf707adbd4d45bbe9bd0f492a35944bb0508e8", 30],
  ["1cd6e0a3709e829ad7ea9da4e612a7fea1d2c415cab98148374256f44c4e46cc", 30],
  ["bb5fa84dfd68f7f767cf8974385e697992e4fbb88085c73af007a8fb23232a70", 30],
  ["4a5b906e593fc5cefc3c2f451e9c412743299a86a980372b11e5ad4a56c03714", 30],
  ["946f0cac819730f61e142c70821bdd3ede4f24f78957e7e655f39a016466b36d", 30],
  ["1348c535e32606dfa34285f79a2a88077b9aa63de7c47852fa942145829a3e3c", 30],
  ["843f32eb79952702fced8d2ad670099293714f4e55dc01fbe27777abe75523d3", 1],
  ["e32359ead9f97a854e4034acef788c67840f723dc208994f3e56942323be271c", 2],
  ["9dbd58b451133f670ddabc4cf4c70529cba7c4adc25c4a2a9f80e0cd9494718a", 4],
  ["be9de2b36dfbe8f9756e59dd6adac07bf113827a740fb7141b5127dfda63a0c3", 6],
  ["db0cd5cd4a5eab150d58a2ba68c92ae875aa42f34ff6857c925ff64a44a30ca8", 7],
]);

function computeKeySignature16(prefix6: string, secret: string): string {
  // 16 base-32 characters = 80 bits of HMAC-SHA256 authentication tag
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`igseek-license-v2:${prefix6}`, "utf8")
    .digest();
  let sig = "";
  for (let i = 0; i < 16; i++) {
    sig += KEY_ALPHABET[digest[i] % KEY_ALPHABET.length];
  }
  return sig;
}

/**
 * Generates a self-verifying 80-bit HMAC-signed single-use IGseek Pro license key.
 * Requires LICENSE_KEY_SIGNING_SECRET (>= 32 bytes) in environment.
 */
export function generateSignedLicenseKey(durationDays = 30, seed?: string): string {
  const secret = getLicenseKeySigningSecret();
  if (!secret) {
    throw new Error("LICENSE_KEY_SIGNING_SECRET (>= 32 bytes) is required to generate license keys");
  }
  const code = DAYS_TO_DURATION_CODE[durationDays] || "M1";
  const randBytes = seed
    ? crypto.createHash("sha256").update(seed, "utf8").digest()
    : crypto.randomBytes(8);
  let serial = "";
  for (let i = 0; i < 4; i++) {
    serial += KEY_ALPHABET[randBytes[i] % KEY_ALPHABET.length];
  }
  const prefix6 = `${code}${serial}`;
  const sig16 = computeKeySignature16(prefix6, secret);
  return `IGSK-${prefix6}-${sig16.slice(0, 4)}-${sig16.slice(4, 8)}-${sig16.slice(8, 12)}-${sig16.slice(12, 16)}`;
}

/**
 * Verifies an 80-bit HMAC-signed IGseek Pro license key and extracts its encoded durationDays.
 */
export function verifySignedLicenseKey(normalized: string): { valid: boolean; durationDays: number } | null {
  const secret = getLicenseKeySigningSecret();
  if (!secret) return null;
  if (!SIGNED_V2_KEY_REGEX.test(normalized)) return null;
  const body22 = normalized.slice(5).replace(/-/g, "");
  if (body22.length !== 22) return null;
  const code = body22.slice(0, 2);
  const durationDays = DURATION_CODE_TO_DAYS[code];
  if (!durationDays) return null;
  const prefix6 = body22.slice(0, 6);
  const providedSig = body22.slice(6, 22);
  const expectedSig = computeKeySignature16(prefix6, secret);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { valid: true, durationDays };
}

/**
 * Normalizes a user-entered license key: trims whitespace/quotes, converts to
 * uppercase, normalizes Unicode dashes, and inserts standard hyphens if the
 * user pasted the 16 characters continuously (e.g. `IGSKXXXXXXXXXXXX`).
 */
// Customers often type keys on a Russian keyboard layout: map Cyrillic
// look-alike capitals to their Latin counterparts.
export function hashLicenseKey(normalized: string): string {
  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

function parseEnvHashSet(rawValue: string | undefined): Set<string> {
  const raw = (rawValue || "").trim();
  if (!raw) return new Set();
  const out = new Set<string>();
  for (const entry of raw.split(/[\s,;]+/)) {
    const clean = entry.trim().toLowerCase();
    if (/^[a-f0-9]{64}$/.test(clean)) {
      out.add(clean);
    }
  }
  return out;
}

export function isKnownLicenseKeyHash(
  keyHash: string,
  extraAllowedHashes?: ReadonlySet<string>,
  normalizedKey?: string,
): boolean {
  const clean = String(keyHash || "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(clean)) return false;
  if (PRO_LICENSE_KEY_HASHES.has(clean) || COMPENSATION_45D_KEY_HASHES.has(clean)) return true;
  if (CUSTOM_DURATION_KEY_HASHES.has(clean)) return true;
  if (ULTRA_LICENSE_KEY_HASHES.has(clean)) return true;
  if (extraAllowedHashes?.has(clean)) return true;
  if (normalizedKey && verifySignedLicenseKey(normalizedKey)?.valid) return true;
  if (parseEnvHashSet(process.env.EXTRA_PRO_KEY_HASHES).has(clean)) return true;
  if (parseEnvHashSet(process.env.EXTRA_ULTRA_KEY_HASHES).has(clean)) return true;
  return parseEnvHashSet(process.env.EXTRA_PRO_45D_KEY_HASHES).has(clean);
}

/**
 * Returns every statically known key hash matching a 12-char prefix together
 * with its canonical duration. Used to corroborate unsigned profile fields:
 * the duration must come from the server-side key registry, never from the
 * client-writable `redeemed_keys` document.
 */
export function findKnownLicenseHashesByPrefix(
  prefix: string,
): Array<{ hash: string; durationDays: number; tier: LicenseKeyTier }> {
  const clean = String(prefix || "").trim().toLowerCase();
  if (!/^[a-f0-9]{1,64}$/.test(clean)) return [];
  const hashes = new Set<string>([
    ...PRO_LICENSE_KEY_HASHES,
    ...COMPENSATION_45D_KEY_HASHES,
    ...CUSTOM_DURATION_KEY_HASHES.keys(),
    ...ULTRA_LICENSE_KEY_HASHES.keys(),
    ...parseEnvHashSet(process.env.EXTRA_PRO_KEY_HASHES),
    ...parseEnvHashSet(process.env.EXTRA_ULTRA_KEY_HASHES),
    ...parseEnvHashSet(process.env.EXTRA_PRO_45D_KEY_HASHES),
  ]);
  return [...hashes]
    .filter((hash) => hash.startsWith(clean))
    .sort()
    .map((hash) => ({ hash, durationDays: getLicenseKeyDurationDays(hash), tier: getLicenseKeyTier(hash) }));
}

export function getLicenseKeyTier(keyHash: string): LicenseKeyTier {
  const clean = String(keyHash || "").trim().toLowerCase();
  if (ULTRA_LICENSE_KEY_HASHES.has(clean) || parseEnvHashSet(process.env.EXTRA_ULTRA_KEY_HASHES).has(clean)) {
    return "ultra";
  }
  return "pro";
}

export function getLicenseKeyDurationDays(keyHash: string, normalizedKey?: string): number {
  const clean = String(keyHash || "").trim().toLowerCase();
  const ultraDays = ULTRA_LICENSE_KEY_HASHES.get(clean);
  if (ultraDays && ultraDays >= 1) {
    return ultraDays;
  }
  const customDays = CUSTOM_DURATION_KEY_HASHES.get(clean);
  if (customDays && customDays >= 1) {
    return customDays;
  }
  if (
    COMPENSATION_45D_KEY_HASHES.has(clean) ||
    parseEnvHashSet(process.env.EXTRA_PRO_45D_KEY_HASHES).has(clean)
  ) {
    return 45;
  }
  if (normalizedKey) {
    const signed = verifySignedLicenseKey(normalizedKey);
    if (signed?.valid && signed.durationDays >= 1) {
      return signed.durationDays;
    }
  }
  return 30;
}
