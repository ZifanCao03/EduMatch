/**
 * order_list_agency - 中介端订单列表（分页）
 * 输入：agencyId（必填），status（可选），page，pageSize
 * 输出：{ code: 0, data: { list, total, page, pageSize } }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const agencyId = event.agencyId || wxContext.OPENID
  const status = event.status || null
  const page = event.page || 1
  const pageSize = Math.min(event.pageSize || 20, 100)

  try {
    /* 构建查询条件 */
    let where = { agencyId }

    if (status && status !== 'all') {
      where.status = status
    }

    /* 查询总数 */
    const countRes = await db.collection('orders').where(where).count()
    const total = countRes.total

    /* 查询分页数据 */
    const listRes = await db.collection('orders')
      .where(where)
      .orderBy('createTime', 'desc')
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .get()

    return {
      code: 0,
      data: {
        list: listRes.data,
        total,
        page,
        pageSize
      }
    }
  } catch (err) {
    console.error('[order_list_agency] 查询失败:', err)
    return { code: 9999, message: '系统异常', error: err.message }
  }
}
