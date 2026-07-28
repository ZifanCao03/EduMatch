/**
 * order_list_teacher - 教员端订单列表（订单广场）
 * 输入：status='recruiting'（固定），page，pageSize
 * 输出：{ code: 0, data: { list, total, page, pageSize } }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

exports.main = async (event, context) => {
  const page = event.page || 1
  const pageSize = Math.min(event.pageSize || 20, 100)

  try {
    const where = { status: 'recruiting' }

    const countRes = await db.collection('orders').where(where).count()
    const total = countRes.total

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
    console.error('[order_list_teacher] 查询失败:', err)
    return { code: 9999, message: '系统异常', error: err.message }
  }
}
