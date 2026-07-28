/**
 * order_collect - 收藏/取消收藏
 * 输入：orderId + teacherId
 * 处理：维护 users 集合的 favorites 数组 + orders 集合的 collectCount
 * 输出：{ code: 0, data: { collected: bool, collectCount: number } }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const { orderId } = event
  const teacherId = event.teacherId || wxContext.OPENID

  if (!orderId || !teacherId) {
    return { code: 1004, message: '参数不完整' }
  }

  try {
    /* 查询用户 */
    const userRes = await db.collection('users')
      .where({ _openid: teacherId })
      .get()

    if (!userRes.data || userRes.data.length === 0) {
      return { code: 1003, message: '用户不存在' }
    }

    const user = userRes.data[0]
    const favorites = user.favorites || []
    const isCollected = favorites.includes(orderId)

    if (isCollected) {
      /* 取消收藏 */
      await db.collection('users').doc(user._id).update({
        data: {
          favorites: _.pull(orderId)
        }
      })
      await db.collection('orders').doc(orderId).update({
        data: { collectCount: _.inc(-1) }
      })
      return {
        code: 0,
        message: '已取消收藏',
        data: { collected: false, collectCount: -1 }
      }
    } else {
      /* 添加收藏 */
      await db.collection('users').doc(user._id).update({
        data: {
          favorites: _.addToSet(orderId)
        }
      })
      await db.collection('orders').doc(orderId).update({
        data: { collectCount: _.inc(1) }
      })
      return {
        code: 0,
        message: '已收藏',
        data: { collected: true, collectCount: 1 }
      }
    }
  } catch (err) {
    console.error('[order_collect] 操作失败:', err)
    return { code: 9999, message: '系统异常', error: err.message }
  }
}
