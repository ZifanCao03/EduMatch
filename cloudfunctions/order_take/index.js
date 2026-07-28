/**
 * order_take - 接单（原子操作）
 * 输入：订单 _id + 教员信息（teacherId, teacherName）
 * 处理：原子更新 status='in_progress' + teacherId + teacherName
 * 输出：{ code: 0, data: 更新后的订单 }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const { orderId, teacherName } = event
  const teacherId = event.teacherId || wxContext.OPENID

  if (!orderId) {
    return { code: 1004, message: '订单ID不能为空' }
  }
  if (!teacherId) {
    return { code: 1004, message: '教员ID不能为空' }
  }

  try {
    /* 原子操作：只有在 status='recruiting' 且 teacherId 为空时才更新 */
    const updateRes = await db.collection('orders')
      .where({
        _id: orderId,
        status: 'recruiting',
        teacherId: _.or(_.exists(false), _.eq(''))
      })
      .update({
        data: {
          status: 'in_progress',
          teacherId: teacherId,
          teacherName: (teacherName || '').trim(),
          updateTime: db.serverDate(),
          updated_at: db.serverDate()
        }
      })

    if (updateRes.stats.updated === 0) {
      /* 没有被更新 → 订单已被接或状态不对 */
      const orderRes = await db.collection('orders').doc(orderId).get()
      if (!orderRes.data) {
        return { code: 1001, message: '订单不存在' }
      }
      if (orderRes.data.status !== 'recruiting') {
        return { code: 1002, message: '订单已被接单或状态已变更' }
      }
      return { code: 1002, message: '接单失败，订单已被他人抢先接单' }
    }

    /* 返回更新后的订单 */
    const updated = await db.collection('orders').doc(orderId).get()
    return {
      code: 0,
      message: '接单成功',
      data: updated.data
    }
  } catch (err) {
    console.error('[order_take] 接单失败:', err)
    return { code: 9999, message: '系统异常', error: err.message }
  }
}
