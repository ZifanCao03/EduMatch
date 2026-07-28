/**
 * order_delete - 删除订单（软删除）
 * 输入：订单 _id
 * 输出：{ code: 0, message: '删除成功' }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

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

    /* 软删除：状态改为 cancelled */
    await db.collection('orders').doc(orderId).update({
      data: {
        status: 'cancelled',
        updateTime: db.serverDate(),
        updated_at: db.serverDate()
      }
    })

    return { code: 0, message: '删除成功' }
  } catch (err) {
    console.error('[order_delete] 删除失败:', err)
    return { code: 9999, message: '系统异常', error: err.message }
  }
}
