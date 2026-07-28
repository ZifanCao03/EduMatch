/**
 * order_publish - 发布订单
 * 输入：订单表单数据（不含 _id, createTime, status）
 * 处理：自动生成订单编号（YYMMDD + 当日序号），写入 orders 集合
 * 输出：{ code: 0, data: 完整订单对象 }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID

  try {
    /* 参数校验 */
    const { subject, grade, address, latitude, longitude, price_min, price_max, frequency, duration, remark } = event

    if (!subject || !grade) {
      return { code: 1004, message: '科目和年级不能为空' }
    }
    if (!address) {
      return { code: 1004, message: '上课地址不能为空' }
    }
    if (!price_min || !price_max || Number(price_min) <= 0 || Number(price_max) <= 0) {
      return { code: 1004, message: '价格信息不完整' }
    }

    /* 生成订单编号：YYMMDD + 当日序号 */
    const now = new Date()
    const prefix = String(now.getFullYear()).slice(2)
      + String(now.getMonth() + 1).padStart(2, '0')
      + String(now.getDate()).padStart(2, '0')

    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0)
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)

    const countRes = await db.collection('orders')
      .where(_.and([
        { createTime: _.gte(startOfDay) },
        { createTime: _.lte(endOfDay) }
      ]))
      .count()

    const orderNumber = prefix + String(countRes.total + 1).padStart(2, '0')

    /* 构建订单数据 */
    const orderData = {
      orderNumber,
      subject: subject.trim(),
      grade: grade.trim(),
      address: address.trim(),
      address_detail: address.trim(),
      location: latitude && longitude
        ? db.Geo.Point(Number(longitude), Number(latitude))
        : null,
      price_min: Number(price_min),
      price_max: Number(price_max),
      salaryRange: `${price_min}-${price_max}元/小时`,
      frequency: (frequency || '').trim(),
      duration: (duration || '').trim(),
      remark: (remark || '').trim(),
      requirements: (remark || '').trim(),
      status: 'recruiting',
      teacherId: '',
      teacherName: '',
      agencyId: openid || event.agencyId || '',
      agencyName: event.agencyName || '',
      createTime: db.serverDate(),
      updateTime: db.serverDate(),
      updated_at: db.serverDate(),
      viewCount: 0,
      collectCount: 0
    }

    /* 写入数据库 */
    const addRes = await db.collection('orders').add({ data: orderData })

    return {
      code: 0,
      message: '发布成功',
      data: {
        _id: addRes._id,
        ...orderData,
        createTime: now,
        updateTime: now,
        updated_at: now
      }
    }
  } catch (err) {
    console.error('[order_publish] 发布失败:', err)
    return { code: 9999, message: '系统异常', error: err.message }
  }
}
