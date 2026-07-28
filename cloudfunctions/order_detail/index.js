/**
 * order_detail - 查询单条订单详情
 * 输入：orderId
 * 输出：{ code: 0, data: 订单对象 }
 * 额外：自动递增 viewCount
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const { orderId } = event

  if (!orderId) {
    return { code: 1004, message: '订单ID不能为空' }
  }

  try {
    const orderRes = await db.collection('orders').doc(orderId).get()
    if (!orderRes.data) {
      return { code: 1001, message: '订单不存在' }
    }

    /* 非阻塞：递增浏览次数 */
    db.collection('orders').doc(orderId).update({
      data: { viewCount: _.inc(1) }
    }).catch(() => {})

    return { code: 0, data: orderRes.data }
  } catch (err) {
    console.error('[order_detail] 查询失败:', err)
    return { code: 9999, message: '系统异常', error: err.message }
  }
}
