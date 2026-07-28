/**
 * order_update - 编辑订单
 * 输入：订单 _id + 更新字段
 * 限制：仅 status='recruiting' 时可编辑
 * 输出：{ code: 0, data: 更新后的订单对象 }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

exports.main = async (event, context) => {
  const { orderId, ...updateFields } = event

  if (!orderId) {
    return { code: 1004, message: '订单ID不能为空' }
  }

  try {
    /* 先查当前状态 */
    const orderRes = await db.collection('orders').doc(orderId).get()
    if (!orderRes.data) {
      return { code: 1001, message: '订单不存在' }
    }

    const order = orderRes.data
    if (order.status !== 'recruiting') {
      return { code: 1003, message: '仅招募中的订单可编辑' }
    }

    /* 构建更新数据（只更新传入的字段） */
    const data = { updateTime: db.serverDate(), updated_at: db.serverDate() }

    if (updateFields.subject !== undefined) data.subject = updateFields.subject.trim()
    if (updateFields.grade !== undefined) data.grade = updateFields.grade.trim()
    if (updateFields.address !== undefined) {
      data.address = updateFields.address.trim()
      data.address_detail = updateFields.address.trim()
    }
    if (updateFields.latitude !== undefined && updateFields.longitude !== undefined) {
      data.location = db.Geo.Point(Number(updateFields.longitude), Number(updateFields.latitude))
    }
    if (updateFields.price_min !== undefined) data.price_min = Number(updateFields.price_min)
    if (updateFields.price_max !== undefined) data.price_max = Number(updateFields.price_max)
    if (updateFields.frequency !== undefined) data.frequency = updateFields.frequency.trim()
    if (updateFields.duration !== undefined) data.duration = updateFields.duration.trim()
    if (updateFields.remark !== undefined) data.remark = updateFields.remark.trim()
    if (updateFields.requirements !== undefined) data.requirements = updateFields.requirements.trim()

    /* 更新 salaryRange */
    const pm = data.price_min || order.price_min
    const px = data.price_max || order.price_max
    data.salaryRange = `${pm}-${px}元/小时`

    await db.collection('orders').doc(orderId).update({ data })

    /* 返回合并后的完整数据 */
    const updated = await db.collection('orders').doc(orderId).get()
    return { code: 0, message: '更新成功', data: updated.data }
  } catch (err) {
    console.error('[order_update] 更新失败:', err)
    return { code: 9999, message: '系统异常', error: err.message }
  }
}
