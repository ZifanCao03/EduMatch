// 云函数 initDatabase —— 创建数据库集合
const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()

exports.main = async (event, context) => {
  const collections = ['users', 'orders', 'intentions']
  const results = []

  for (const name of collections) {
    try {
      await db.createCollection(name)
      results.push({ collection: name, status: 'created' })
      console.log(`集合 ${name} 创建成功`)
    } catch (e) {
      // errCode -502005 表示集合已存在
      if (e.errCode === -502005) {
        results.push({ collection: name, status: 'already_exists' })
        console.log(`集合 ${name} 已存在，跳过`)
      } else {
        results.push({ collection: name, status: 'error', message: e.message })
        console.error(`集合 ${name} 创建失败：`, e)
      }
    }
  }

  return {
    results,
    nextSteps: [
      '1. orders 集合权限设为「所有用户可读，仅创建者可写」（否则小程序端看不到Web端发布的订单）',
      '2. users 集合权限设为「所有用户可读，仅创建者可写」',
      '3. intentions 集合权限设为「所有用户可读，仅创建者可写」',
      '4. 在 orders 集合为 location 字段创建地理位置索引',
      '5. 在 orders 集合创建复合索引：status(升序) + subject(升序)',
      '6. ⚠️ 安全规则设置路径：微信开发者工具 → 云开发控制台 → 数据库 → 集合 → 权限设置'
    ]
  }
}
