# 🚀 EduMatch —— 环境搭建指南

## 第一步：在微信开发者工具中打开项目

1. 打开 **微信开发者工具**
2. 选择「导入项目」，目录指向本文件夹
3. **AppID** 使用你自己的小程序 AppID（没有就去 mp.weixin.qq.com 注册）
4. 打开后，点击工具栏「**云开发**」按钮开通云环境
5. 创建一个新环境（建议命名 `dev`），记录下**环境 ID**（形如 `cloud1-xxxxxxxxx`）

## 第二步：修改配置文件

1. 打开 `miniprogram/app.js`，将 `env: 'cloud1-xxxxxxxxx'` 替换为你实际的环境 ID
2. 打开 `project.config.json`，将 `appid` 字段替换为你的真实 AppID

## 第三步：部署云函数

在微信开发者工具中：

1. 右键 `cloudfunctions/getOpenId` → 「**上传并部署：云端安装依赖**」
2. 右键 `cloudfunctions/initDatabase` → 「**上传并部署：云端安装依赖**」
3. 如果提示选择环境，选择你刚创建的环境

## 第四步：运行初始化

1. 点击工具栏「编译」运行小程序
2. 在模拟器页面中：
   - 点击「**检测云环境**」→ 确认云环境就绪
   - 点击「**调用 getOpenId**」→ 验证能获取到 OpenID
   - 点击「**创建集合**」→ 自动创建 users、orders、intentions 三个集合

## 第五步：手动配置（⚠️ 必须执行）

### 5.1 设置集合权限

进入 **云开发控制台** → **数据库**，对以下三个集合分别设置权限：

| 集合 | 权限 |
|------|------|
| users | **仅创建者可读写** |
| orders | **仅创建者可读写** |
| intentions | **仅创建者可读写** |

### 5.2 创建地理索引

云开发控制台 → 数据库 → orders → **索引管理** → 新建索引：

| 字段 | 类型 |
|------|------|
| location | 地理位置索引 |

### 5.3 创建复合索引

云开发控制台 → 数据库 → orders → **索引管理** → 新建索引：

| 字段 | 排序 |
|------|------|
| status | 升序 |
| subject | 升序 |

## 验证清单

全部完成后，确认以下项目：

- [ ] 小程序能正常编译运行
- [ ] 点击「调用 getOpenId」能返回 OpenID
- [ ] 云开发控制台中能看到 users、orders、intentions 三个集合
- [ ] 三个集合的权限均为「仅创建者可读写」
- [ ] orders 集合有 location 的地理位置索引
- [ ] orders 集合有 status+subject 的复合索引

## 数据模型参考

### users
| 字段 | 类型 | 说明 |
|------|------|------|
| _openid | string | 用户标识(自动) |
| role | string | "student" / "agent" |
| nickname | string | 昵称 |
| avatar | string | 头像 URL |
| phone | string | 手机号 |
| teach_subjects | array | 学生专属：可教科目 |
| teach_grades | array | 学生专属：可教年级 |
| min_price | number | 最低期望价格 |
| max_distance | number | 最大授课距离 |
| location | geoPoint | 地理位置 |
| created_at | date | 创建时间 |
| updated_at | date | 更新时间 |

### orders
| 字段 | 类型 | 说明 |
|------|------|------|
| agent_id | string | 发单中介 ID |
| subject | string | 科目 |
| grade | string | 年级 |
| location | geoPoint | 地理位置 |
| address_detail | string | 详细地址 |
| price_min | number | 最低价格 |
| price_max | number | 最高价格 |
| status | string | "pending"/"trial"/"matched"/"closed" |
| candidate_list | array | 候选人列表 |
| selected_student | string | 选中学生 ID |
| published_at | date | 发布时间 |
| matched_at | date | 匹配时间 |
| updated_at | date | 更新时间 |

### intentions
| 字段 | 类型 | 说明 |
|------|------|------|
| order_id | string | 关联订单 ID |
| student_id | string | 意向学生 ID |
| status | string | "pending"/"contacted"/"rejected" |
| created_at | date | 创建时间 |
