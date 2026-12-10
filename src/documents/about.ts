import { renderDocument } from './document'
export { showDocumentSection as showAboutSection } from './document'

const museum = 'https://zjumaa.zju.edu.cn'
const photos = import.meta.env.BASE_URL + 'about/'

export function renderAbout(container: HTMLElement, sectionHref: (id: string) => string) {
  const cover = new Image(720, 362)
  cover.src = photos + 'museum.webp'
  cover.alt = '浙大艺博馆砌块立面、馆前水池和 ZJUMAA 字标'

  const article = document.createElement('article')
  article.innerHTML = `
    <h1 tabindex="-1">关于博物馆</h1>
    <p class="document-lead">浙江大学艺术与考古博物馆坐落在紫金港校区西南端。这里既是面向公众的博物馆，也是浙江大学开展艺术史与考古实物教学的课堂。</p>

    <section aria-labelledby="overview">
      <h2 id="overview">博物馆概况</h2>
      <p>2009 年，浙江大学与艺术史学家方闻共同倡议筹建浙大艺博馆。博物馆于 2019 年 9 月 8 日开馆，2024 年获评国家一级博物馆。</p>
      <p>艺博馆将收藏、展览、文物保护、教学和研究带入同一座建筑。公众可以通过展览接触不同历史时期的艺术与物质文化，学生也可以在实物前学习观察、比较和解读。</p>
      <p><a href="${museum}/71791/list.htm">馆方简介</a></p>
    </section>

    <section aria-labelledby="architecture">
      <h2 id="architecture">建筑与空间</h2>
      <p>馆舍由格鲁克曼·唐建筑师事务所主持设计。灰色砌块穿插红色横带，玻璃与金属格栅将自然光引入馆内的公共长廊。</p>
      <p>一层聚集四间展厅、藏品库房、修复展示室和报告厅。二至四层设有艺术史教室、研究空间和方闻图书馆，图书馆以不同文明的艺术与考古专科图籍支持教学和研究。</p>
      <figure>
        <img src="${photos}gallery.webp" alt="夕阳穿过右侧玻璃窗，落在艺博馆长廊的灰砖墙与地面上" width="720" height="480" loading="lazy">
        <figcaption>浙大艺博馆公共长廊</figcaption>
      </figure>
      <p><a href="https://www.gluckmantang.com/projects/zumaa/">设计方馆舍资料</a></p>
    </section>

    <section aria-labelledby="collections">
      <h2 id="collections">馆藏与教育</h2>
      <p>从颜真卿楷书西亭记残碑、小横山南朝墓画像砖，到乾隆平定西域战图铜版画，馆藏为书法、考古与图像史提供了不同类型的实物材料。博物馆通过展览、讲座和公共教育活动，让这些材料进入教学，也向公众开放讨论。</p>
      <p>到馆观展时，可查阅馆方公布的志愿者导览场次，在相应展厅入口集合。</p>
      <p><a href="${museum}/71816/list.htm">馆方导览服务</a></p>
    </section>

    <section aria-labelledby="visit">
      <h2 id="visit">参观信息</h2>
      <dl class="document-facts">
        <dt>馆址</dt>
        <dd>杭州市西湖区余杭塘路 866 号，浙江大学紫金港校区西区</dd>
        <dt>开放时间</dt>
        <dd>周二至周日 9:00–17:00，16:30 停止入馆。周一闭馆，节假日安排见馆方公告。</dd>
        <dt>票价</dt>
        <dd>免费开放。个人、团队和暑期的入馆手续见参观预约页面。</dd>
      </dl>
      <ul class="document-links" aria-label="馆方链接">
        <li><a href="${museum}/71813/list.htm">参观预约</a></li>
        <li><a href="${museum}/71814/list.htm">交通信息</a></li>
        <li><a href="${museum}/">博物馆官网</a></li>
      </ul>
    </section>
  `

  renderDocument(container, { article, cover, sectionHref })
}
