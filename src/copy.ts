export const museumName = '浙江大学艺术与考古博物馆'
export const monogram = 'ZJUMAA'
export const invitation = '走进历史→'
export const introduction =
  '在紫金港校园西侧，浅灰砌块与玻璃围合出一座静谧的博物馆。水池映着入口的格栅，日光沿长廊徐徐移过。从门厅的青铜雁出发，循着铜上的纹、石上的字，一路走进明人的山水和庭院。'

export type XYZ = [number, number, number]
type Exhibit = {
  file: string
  name: string
  text: string
  kind: 'object' | 'painting'
  support: 'plinth' | 'pins' | 'wedge' | 'scroll'
  span: number // longest object dimension, or mounted scroll height, in metres
  focusScale?: number // relative to the shared close-up framing
  focusLift?: number // fraction of the viewport height
  base: XYZ
  place: [number, number] // x, z on the public circulation plan
  eye: XYZ
}

export const exhibits: Exhibit[] = [
  {
    file: 'goose', name: '战国雁形尊', kind: 'object', support: 'plinth',
    span: 0.43, focusLift: 0.04, base: [0.75, 1.00, 0.65], place: [2.4, -8], eye: [-0.65, 1.5, -9.4],
    text: '一只雁低首而立，扁喙前探，双足托起浑圆的器腹。匠人把盛酒的器身藏进鸟的轮廓，双翼顺着背盖向尾端收拢。沿盖缘细看，羽纹、环钮与合缝各有位置，鸟的形态和器的用途在此相合。',
  },
  {
    file: 'sword', name: '吴王夫差剑', kind: 'object', support: 'pins',
    span: 0.72, base: [1.1, 0.85, 0.55], place: [2.25, -15.8], eye: [-0.65, 1.55, -13.4],
    text: '这柄春秋铜剑以铭文留下吴王夫差之名。剑身中央一道脊线贯向锋端，两侧刃面在光下明暗相分。视线向下，窄格与双箍相接，柄末收作圆首。铜绿和赭色斑驳相间，局部仍可辨见古文字的笔画。',
  },
  {
    file: 'jue', name: '兽面纹爵', kind: 'object', support: 'plinth',
    span: 0.24, focusScale: 0.89, base: [0.68, 0.98, 0.59], place: [2.35, -21.6], eye: [-0.5, 1.52, -19.6],
    text: '从侧面看，长流与尖尾在器口两端伸展，两柱立在口沿之上。视线往下，器身收成三足，侧面伸出弧形的鋬。腹部的纹带随器身转折，兽面的双眼在青铜深浅交错的表面浮现。',
  },
  {
    file: 'chunyu', name: '虎钮錞于', kind: 'object', support: 'plinth',
    span: 0.46, base: [0.75, 0.8, 0.65], place: [2.1, -27.8], eye: [-0.55, 1.53, -25.8],
    text: '这件青铜乐器最生动的地方在器顶。一只小虎立在浅盘中央，昂首，弓起的尾巴在尾端回卷。绕到侧面，虎腹下的空隙透出光。盘沿之下是饱满的肩，器身向下渐渐收窄。',
  },
  {
    file: 'ge', name: '青铜戈', kind: 'object', support: 'pins',
    span: 0.45, base: [0.85, 0.92, 0.54], place: [-3.6, -32.9], eye: [-0.4, 1.53, -30.7],
    text: '戈的形体横向舒展，一端弯曲，另一端平直。平展的铜面上，颜色从深褐渐渐转为青绿。沿着边缘缓缓转动视角，凹处的锈色、细小的缺口和器身上透光的孔便依次显现。',
  },
  {
    file: 'stele', name: '颜真卿西亭记碑', kind: 'object', support: 'wedge',
    span: 1.33, base: [1.55, 0.35, 0.85], place: [-8.7, -36.8], eye: [-5.1, 1.62, -34.8],
    text: '唐大历十二年，颜真卿任湖州刺史，为修葺西亭撰文书碑。石灰岩从中部斜断，留下高低不齐的断口。碑面字迹历经磨蚀，转至碑阴，还能寻到篆书题名与楷书正文，沿石而读，可见一碑数面的书写。',
  },
  {
    file: 'chunxuan', name: '沈周《椿萱图》', kind: 'painting', support: 'scroll',
    span: 1.84, base: [1.18, 0.34, 0.56], place: [-9.8, -41.2], eye: [-5.5, 1.55, -40.3],
    text: '安徽博物院藏。椿树与萱草，在古人的诗画里常寄托对父母的思念。沈周把高树和低处的草木收入同一立轴。沿画幅由上而下近看，树枝的转折与草叶的舒展，各有用笔的节奏。',
  },
  {
    file: 'wanhe', name: '文徵明《万壑争流图》', kind: 'painting', support: 'scroll',
    span: 1.94, base: [1.05, 0.34, 0.56], place: [-9.8, -45.7], eye: [-5.5, 1.55, -44.6],
    text: '南京博物院藏。这轴山水把层层山势收入狭长的画幅。循着山谷向下看，两侧坡岸时而靠拢，时而让开一线水路。细笔积成的山石与树丛之间，留白把远近相隔的景物连在一起。',
  },
  {
    file: 'liduanduan', name: '唐寅《李端端图》', kind: 'painting', support: 'scroll',
    span: 1.8, base: [1.27, 0.34, 0.56], place: [-9.8, -50.8], eye: [-5.5, 1.55, -49.7],
    text: '南京博物院藏，亦称《李端端落籍图》。唐寅把李端端的故事画成一场相见。人物的朝向、目光和手势，牵引着观者的视线。拉近画面，先看人物之间留出的距离，再看衣褶的长线和周围景物的细笔，便能读出画中的停顿。',
  },
  {
    file: 'jiange', name: '仇英《剑阁图》', kind: 'painting', support: 'scroll',
    span: 1.9, base: [1.18, 0.34, 0.56], place: [-6.7, -55.8], eye: [-4.9, 1.55, -52.5],
    text: '上海博物馆藏。山势几乎占满了立轴，行旅的路在峭壁之间时隐时现。顺着画幅从高处向下寻，远峰、山径和人物逐层展开。崖壁上细密的线条与路上微小的人影，让人感到剑阁山路的险峻。',
  },
]
